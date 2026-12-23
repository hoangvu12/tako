import { z } from "zod";

import { APPROVAL_MODES } from "../../../packages/shared/approval-mode.ts";
import type { Coordinator, HandoffView } from "../coordinator.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute, type LinkCaller } from "../device-link/route.ts";
import { passedOnSchema } from "../passed-on.ts";
import { reachRefusal } from "../peer-roster.ts";
import type { OutputSchema } from "../runtime/output.ts";
import { awayStateSchema, jobFilesSchema, originSchema } from "../runtime/store.ts";
import { unreadChanges } from "../runtime/tree.ts";
import type { Assignment, AwayState } from "../runtime/types.ts";
import type { Store } from "../store.ts";
import type { BotJobs } from "./bot-jobs.ts";
import { withNote, type JobFiles } from "./job-files.ts";
import { jobTitle, type JobLines, type JobNeeds } from "./job-lines.ts";

const POLL_MS = 1_000;
const TIMEOUT_MS = 5_000;
/** The other Device fetches the files before it answers. */
const FILES_TIMEOUT_MS = 5 * 60_000;
const OLDER_APP = "No such device link route.";

const change = z.object({ id: z.string().min(1), text: z.string().min(1), files: jobFilesSchema.optional(), passedOn: passedOnSchema.optional() });
const by = z.union([z.object({ kind: z.literal("person") }), z.object({ kind: z.literal("bot"), botId: z.string(), name: z.string() })]);
const needs = z.object({ state: z.enum(["needs-answer", "needs-ok"]), at: z.object({ botId: z.string(), threadId: z.string(), messageId: z.string() }) });
const lastStep = z.object({ step: z.string(), at: z.number() });
const jobState = z.object({ job: awayStateSchema, needs: needs.optional(), lastStep: lastStep.optional() });

const jobOpen = linkRoute("bot-job-open", z.object({
  id: z.string().min(1), botId: z.string().min(1), outside: z.boolean(), text: z.string().min(1), title: z.string().optional(), redoOf: z.string().optional(),
  mode: z.enum(["work", "consult", "notify"]), reply: z.enum(["resume", "poll", "none"]), origin: originSchema, person: z.string().optional(),
  files: jobFilesSchema.optional(), passedOn: passedOnSchema.optional(), doneWhen: z.string().optional(), expecting: z.boolean().optional(), outputSchema: z.record(z.string(), z.unknown()).optional(),
  from: z.object({ botId: z.string().min(1), name: z.string(), threadId: z.string().min(1), level: z.enum(APPROVAL_MODES), peers: z.array(z.string()).optional(), visibility: z.unknown().optional() }),
}), jobState);
const jobStateOf = linkRoute("bot-job-state", z.object({ id: z.string().min(1) }), jobState);
const jobChange = linkRoute("bot-job-change", z.object({ id: z.string().min(1), change }), jobState.extend({ taken: z.boolean() }));
const jobStop = linkRoute("bot-job-stop", z.object({ id: z.string().min(1), by }), z.object({}));

export interface AwayJobsDeps {
  link: Pick<DeviceLink, "name" | "devices" | "call" | "handle">;
  coordinator: Coordinator;
  lines: JobLines;
  jobs: Pick<BotJobs, "admit" | "take" | "stop">;
  files: Pick<JobFiles, "bring" | "land">;
  /** Why the asking bot may not have this answer. */
  withheld(job: HandoffView): string | undefined;
  store: Pick<Store, "bot" | "ownBot">;
  outside(threadId: string): boolean;
  /** Whom the job's work acts for. */
  person(jobId: string): string | undefined;
  actsFor(jobId: string, person: string): void;
  lastStep(threadId: string): z.infer<typeof lastStep> | undefined;
}

export interface AwayStanding {
  needs?: JobNeeds;
  lastStep?: z.infer<typeof lastStep>;
}

/** Jobs a bot here gave a bot on another Device. That Device runs the job under the same id and decides how it stands;
 * this one opens it, sends what comes after it, in order and until it is confirmed, and asks how it stands. */
export function createAwayJobs(deps: AwayJobsDeps) {
  const { link, coordinator, lines, files, store } = deps;
  const standing = new Map<string, AwayStanding>();
  const busy = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const failed = (job: Assignment, why: string): AwayState =>
    ({ status: "failed", outcome: "host_error", outcomeDetail: why, result: why, level: job.level, threadId: job.assignee.destination.threadId || job.id });

  const timeout = (along: Assignment["files"]) => along?.length ? FILES_TIMEOUT_MS : TIMEOUT_MS;

  function open(job: Assignment) {
    const asker = store.bot(job.requester.botId!);
    if (!asker) throw new DeviceLinkError(410, "The bot that asked was removed.");
    return link.call(job.assignee.device!, jobOpen, {
      id: job.id, botId: job.assignee.botId, outside: deps.outside(job.requester.threadId!), text: job.brief, title: job.title, redoOf: job.redoOf,
      mode: job.mode, reply: job.reply, origin: job.origin, person: deps.person(job.id), files: job.files, passedOn: job.passedOn, doneWhen: job.doneWhen, expecting: job.expecting, outputSchema: job.outputSchema,
      from: { botId: asker.id, name: asker.name, threadId: job.requester.threadId!, level: coordinator.node(job.parentId!)!.level, peers: asker.peers, visibility: asker.visibility },
    }, { timeoutMs: timeout(job.files) });
  }

  async function step(job: Assignment): Promise<void> {
    const device = job.assignee.device!;
    if (!link.devices().find((one) => one.id === device)?.online) return lines.sync(coordinator.node(job.id)!);
    const opened = job.assignee.destination.threadId !== "";
    try {
      if (job.stopDue) {
        await link.call(device, jobStop, { id: job.id, by: job.stoppedBy ?? { kind: "person" } }, { timeoutMs: TIMEOUT_MS });
        coordinator.stopTold(job.id);
        return;
      }
      const next = opened ? unreadChanges(job)[0] : undefined;
      let state: AwayState, heard: AwayStanding;
      if (next) {
        const { job: told, taken, ...rest } = await link.call(device, jobChange, { id: job.id, change: { id: next.id, text: next.text, files: next.files, passedOn: next.passedOn } }, { timeoutMs: timeout(next.files) });
        coordinator.changeTold(job.id, next.id);
        state = taken ? told : { ...told, result: `${told.result}\n\n(It had ended when "${next.text.slice(0, 120)}" reached it. Send that again with this job's id if it still matters.)`.trim() };
        heard = rest;
      } else {
        const { job: told, ...rest } = opened ? await link.call(device, jobStateOf, { id: job.id }, { timeoutMs: TIMEOUT_MS }) : await open(job);
        state = told;
        heard = rest;
      }
      standing.set(job.id, heard);
      if (state.files && !deps.withheld(coordinator.node(job.id)!)) {
        await files.bring(device, state.files);
        state = { ...state, result: withNote(state.result, files.land(job.requester.botId!, jobTitle(coordinator.node(job.id)!), state.files)) };
      }
      await coordinator.mirror(job.id, state);
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      if (error.status >= 500) return;
      if (job.stopDue) return coordinator.stopTold(job.id);
      await coordinator.mirror(job.id, failed(job, error.message === OLDER_APP ? `${link.devices().find((one) => one.id === device)?.name ?? "That device"} runs an older Takodachi: update it there.` : error.message));
    }
    lines.sync(coordinator.node(job.id)!);
  }

  function round(): void {
    clearTimeout(timer);
    timer = undefined;
    const waiting = coordinator.away();
    for (const id of standing.keys()) if (!waiting.some((job) => job.id === id)) standing.delete(id);
    for (const job of waiting) {
      if (busy.has(job.id)) continue;
      busy.add(job.id);
      void step(job).catch((error) => console.error("bot-jobs:", error)).finally(() => busy.delete(job.id));
    }
    if (waiting.length) (timer = setTimeout(round, POLL_MS)).unref?.();
  }

  const given = (id: string, caller: LinkCaller) => {
    const job = coordinator.node(id);
    if (!job || job.requester.device !== caller.id) throw new DeviceLinkError(404, `${link.name} no longer has this job.`);
    return job;
  };
  const stateHere = (id: string): z.input<typeof jobState> => {
    const job = coordinator.node(id)!;
    const lastStep = job.status === "running" ? deps.lastStep(job.threadId) : undefined, card = lines.needs(job);
    return { job: coordinator.awayState(id)!, ...(card ? { needs: card } : {}), ...(lastStep ? { lastStep } : {}) };
  };

  link.handle(jobOpen, async ({ id, botId, outside, person, from: { name, peers, visibility, ...from }, outputSchema, ...job }, caller) => {
    const target = store.ownBot(botId);
    if (!target || target.hidden) throw new DeviceLinkError(404, `That bot is no longer on ${link.name}.`);
    const refused = reachRefusal({ id: from.botId, name, peers, visibility }, target);
    if (refused) throw new DeviceLinkError(403, refused);
    await files.bring(caller.id, job.files);
    if (person) deps.actsFor(id, person);
    deps.jobs.admit(botId, { botId: from.botId, name }, outside, { ...job, id, from: { ...from, device: caller.id }, ...(outputSchema ? { outputSchema: outputSchema as OutputSchema } : {}) });
    return stateHere(id);
  });
  link.handle(jobStateOf, async ({ id }, caller) => (given(id, caller), stateHere(id)));
  link.handle(jobChange, async ({ id, change: sent }, caller) => {
    await files.bring(caller.id, sent.files);
    const taken = await deps.jobs.take(given(id, caller), sent) !== undefined;
    return { taken, ...stateHere(id) };
  });
  link.handle(jobStop, async ({ id, by: who }, caller) => {
    deps.jobs.stop(given(id, caller).requester.botId!, id, who);
    return {};
  });

  return {
    kick: round,
    /** What the Device that runs this job last said of it. */
    standing: (id: string): AwayStanding | undefined => standing.get(id),
  };
}
