import { z } from "zod";

import { TURN_MODES } from "../../../packages/shared/permissions.ts";
import type { Coordinator, HandoffView } from "../coordinator.ts";
import { workPlace, takePlace } from "../carried-work/work-place.ts";
import type { ProjectsElsewhere } from "../carried-work/projects-elsewhere.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute, type LinkCaller } from "../device-link/route.ts";
import { passedOnSchema } from "../passed-on.ts";
import { reachRefusal } from "../peer-roster.ts";
import type { Projects } from "../projects/projects.ts";
import type { OutputSchema } from "../runtime/output.ts";
import { awayStateSchema, jobFilesSchema, originSchema, stoppedBySchema } from "../runtime/store.ts";
import { unreadChanges } from "../runtime/tree.ts";
import type { Assignment, AwayState, Change } from "../runtime/types.ts";
import type { Store } from "../store.ts";
import { ended, type BotJobs } from "./bot-jobs.ts";
import { RECEIVER_FETCHES_FILES_TIMEOUT_MS, withNote, type JobFiles } from "./job-files.ts";
import { jobTitle, type JobLines, type JobNeeds } from "./job-lines.ts";

const POLL_MS = 1_000;
const TIMEOUT_MS = 5_000;

const change = z.object({ id: z.string().min(1), text: z.string().min(1), files: jobFilesSchema.optional(), passedOn: passedOnSchema.optional() });
const needs = z.object({ state: z.enum(["needs-answer", "needs-ok"]), at: z.object({ botId: z.string(), threadId: z.string(), messageId: z.string() }) });
const lastStep = z.object({ step: z.string(), at: z.number() });
const jobState = z.object({ job: awayStateSchema, needs: needs.optional(), lastStep: lastStep.optional() });

const jobOpen = linkRoute("bot-job-open", z.object({
  id: z.string().min(1), botId: z.string().min(1), outside: z.boolean(), text: z.string().min(1), title: z.string().optional(), redoOf: z.string().optional(),
  mode: z.enum(["work", "consult", "notify"]), reply: z.enum(["resume", "poll", "none"]), origin: originSchema,
  files: jobFilesSchema.optional(), passedOn: passedOnSchema.optional(), doneWhen: z.string().optional(), expecting: z.boolean().optional(), outputSchema: z.record(z.string(), z.unknown()).optional(), place: workPlace.optional(),
  from: z.object({ botId: z.string().min(1), name: z.string(), threadId: z.string().min(1), level: z.enum(TURN_MODES), peers: z.array(z.string()).optional() }),
}), jobState);
const jobStateOf = linkRoute("bot-job-state", z.object({ id: z.string().min(1) }), jobState);
const jobChange = linkRoute("bot-job-change", z.object({ id: z.string().min(1), change }), jobState.extend({ taken: z.boolean() }));
const jobStop = linkRoute("bot-job-stop", z.object({ id: z.string().min(1), by: stoppedBySchema }), jobState);

export interface AwayJobsDeps {
  link: Pick<DeviceLink, "name" | "devices" | "call" | "handle">;
  coordinator: Coordinator;
  lines: JobLines;
  jobs: Pick<BotJobs, "admit" | "take" | "stop">;
  files: Pick<JobFiles, "bring" | "bringAll" | "copyToBot">;
  withheld(job: HandoffView): string | undefined;
  store: Pick<Store, "bot" | "ownBot">;
  outside(threadId: string): boolean;
  projects: Pick<Projects, "byId">;
  projectsElsewhere: Pick<ProjectsElsewhere, "put" | "bringBack">;
  lastStep(threadId: string): z.infer<typeof lastStep> | undefined;
}

export interface AwayStanding {
  needs?: JobNeeds;
  lastStep?: z.infer<typeof lastStep>;
}

export function createAwayJobs(deps: AwayJobsDeps) {
  const { link, coordinator, lines, files, store } = deps;
  const standing = new Map<string, AwayStanding>();
  const busy = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const failed = (job: Assignment, why: string): AwayState =>
    ({ status: "failed", outcome: "host_error", outcomeDetail: why, result: why, level: job.level, threadId: job.assignee.destination.threadId || job.id });

  const timeout = (along: Assignment["files"]) => along?.length ? RECEIVER_FETCHES_FILES_TIMEOUT_MS : TIMEOUT_MS;

  async function placeThere(job: Assignment): Promise<{ place?: z.infer<typeof workPlace>; brief: string }> {
    if (!job.placeElsewhere) return { brief: job.brief };
    const { subfolder, worktree } = job.placeElsewhere, project = deps.projects.byId(job.placeElsewhere.project);
    if (!project) throw new DeviceLinkError(410, "The project this job works in was removed.");
    const there = await deps.projectsElsewhere.put(job.assignee.device!, { project, checkout: job.placeElsewhere.checkout });
    if ("error" in there) throw new DeviceLinkError(there.mayWorkLater ? 503 : 409, there.error);
    const { path, tip, commitsGoBack } = there, told = [...new Set([...there.notes, ...there.forThread])];
    return { place: { path, subfolder, tip, commitsGoBack, worktree }, brief: told.length ? `${job.brief}\n\n[${told.join(" ")}]` : job.brief };
  }

  async function open(job: Assignment) {
    const { place, brief } = await placeThere(job);
    if (ended(coordinator.node(job.id)!)) return undefined;
    const asker = store.bot(job.requester.botId!);
    if (!asker) throw new DeviceLinkError(410, "The bot that asked was removed.");
    return link.call(job.assignee.device!, jobOpen, {
      id: job.id, botId: job.assignee.botId, outside: deps.outside(job.requester.threadId!), text: brief, place, title: job.title, redoOf: job.redoOf,
      mode: job.mode, reply: job.reply, origin: job.origin, files: job.files, passedOn: job.passedOn, doneWhen: job.doneWhen, expecting: job.expecting, outputSchema: job.outputSchema,
      from: { botId: asker.id, name: asker.name, threadId: job.requester.threadId!, level: coordinator.node(job.parentId!)!.level, peers: asker.peers },
    }, { timeoutMs: place ? RECEIVER_FETCHES_FILES_TIMEOUT_MS : timeout(job.files) });
  }

  async function tellChange(job: Assignment, { id, text, files: along, passedOn }: Change) {
    const told = await link.call(job.assignee.device!, jobChange, { id: job.id, change: { id, text, files: along, passedOn } }, { timeoutMs: timeout(along) });
    if (told.taken) coordinator.changeTold(job.id, id);
    return told;
  }

  async function step(job: Assignment): Promise<void> {
    const device = job.assignee.device!;
    if (!link.devices().find((one) => one.id === device)?.online) return lines.sync(coordinator.node(job.id)!);
    const opened = job.assignee.destination.threadId !== "";
    try {
      const next = opened ? unreadChanges(job)[0] : undefined;
      const told = job.stopNotTold ? await link.call(device, jobStop, { id: job.id, by: job.stoppedBy ?? { kind: "person" } }, { timeoutMs: TIMEOUT_MS })
        : next ? await tellChange(job, next)
        : opened ? await link.call(device, jobStateOf, { id: job.id }, { timeoutMs: TIMEOUT_MS }) : await open(job);
      if (!told) return;
      let state: AwayState = told.job;
      standing.set(job.id, { needs: told.needs, lastStep: told.lastStep });
      if (job.placeElsewhere && ended(state) && !deps.withheld(coordinator.node(job.id)!)) {
        state = { ...state, result: withNote(state.result, await deps.projectsElsewhere.bringBack(device, job.id, job.placeElsewhere.project)) };
      }
      if (state.answerFiles && !deps.withheld(coordinator.node(job.id)!)) {
        await files.bring(device, state.answerFiles);
        state = { ...state, result: withNote(state.result, files.copyToBot(job.requester.botId!, jobTitle(coordinator.node(job.id)!), state.answerFiles)) };
      }
      if (job.stopNotTold) coordinator.stopTold(job.id, state);
      else await coordinator.mirror(job.id, state);
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      if (error.status >= 500) return;
      if (job.stopNotTold) return coordinator.stopTold(job.id);
      await coordinator.mirror(job.id, failed(job, error.message));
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

  async function stillToTell(jobs: readonly HandoffView[]): Promise<HandoffView[]> {
    const untold = () => {
      const open = new Set(coordinator.away().map((job) => job.id));
      return jobs.filter((job) => open.has(job.id));
    };
    round();
    const online = (job: HandoffView) => link.devices().some((device) => device.id === job.runsOnDevice && device.online);
    for (let waited = 0; waited < TIMEOUT_MS && untold().some(online); waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
    return untold();
  }

  const beingPlaced = new Map<string, Promise<unknown>>();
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

  async function take({ id, botId, outside, from: { name, peers, ...from }, outputSchema, place, ...job }: z.output<typeof jobOpen.input>, caller: LinkCaller) {
    const target = store.ownBot(botId);
    if (!target || target.hidden) throw new DeviceLinkError(404, `That bot is no longer on ${link.name}.`);
    const refused = reachRefusal({ id: from.botId, name, peers }, target);
    if (refused) throw new DeviceLinkError(403, refused);
    await files.bringAll(caller.id, job.files);
    const placed = place && !coordinator.has(id) ? await takePlace(place).catch((error: Error) => { throw new DeviceLinkError(409, error.message); }) : {};
    deps.jobs.admit(botId, { botId: from.botId, name }, outside, { ...job, ...placed, id, from: { ...from, device: caller.id }, ...(outputSchema ? { outputSchema: outputSchema as OutputSchema } : {}) });
    return stateHere(id);
  }
  link.handle(jobOpen, (input, caller) => {
    const taking = take(input, caller);
    beingPlaced.set(input.id, taking.catch(() => {}).finally(() => beingPlaced.delete(input.id)));
    return taking;
  });
  link.handle(jobStateOf, async ({ id }, caller) => (given(id, caller), stateHere(id)));
  link.handle(jobChange, async ({ id, change: sent }, caller) => {
    await files.bringAll(caller.id, sent.files);
    const taken = await deps.jobs.take(given(id, caller), sent) !== "ended";
    return { taken, ...stateHere(id) };
  });
  link.handle(jobStop, async ({ id, by: who }, caller) => {
    await beingPlaced.get(id);
    deps.jobs.stop(given(id, caller).requester.botId!, id, who);
    return stateHere(id);
  });

  return {
    kick: round,
    stillToTell,
    standing: (id: string): AwayStanding | undefined => standing.get(id),
  };
}
