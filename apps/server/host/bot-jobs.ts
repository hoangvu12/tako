import { randomUUID } from "node:crypto";

import type { StoppedBy } from "../../../packages/shared/bot-work.ts";
import type { PassedOnMessage } from "../../../packages/shared/wire.ts";
import type { BotAttachment } from "../bot-attachment.ts";
import type { Coordinator, HandoffOptions, HandoffView, JobFromAway } from "../coordinator.ts";
import type { ThreadWorktrees } from "./thread-worktrees.ts";
import { newSinceLastHandOver, passOn, passOnToFollowUp, type PersonWords } from "../passed-on.ts";
import { AWAITED_SENT_NEXT } from "../peer-brief.ts";
import { peerDeliveryReceipt, type PeerDeliveryReceipt } from "../peer-delivery.ts";
import type { JobFile, JobFolder, JobPlaceElsewhere } from "../runtime/types.ts";
import { personOnly } from "../runtime/questions.ts";
import type { BotRecord, Store, TaskRecord } from "../store.ts";
import type { Teammate } from "../teammates/teammates.ts";
import { jobFile, withNote, type JobFiles } from "./job-files.ts";
import { jobTitle, type JobLines } from "./job-lines.ts";
import { OUTSIDE_STAYS_HERE } from "./outside-lineage.ts";
import { worksWithout, type ProjectPlace } from "./project-place.ts";
import type { createQuestionRouting } from "./question-routing.ts";

export interface JobCall {
  botIds: string[];
  message: string;
  title?: string;
  job?: string;
  files: string[];
  reply: "resume" | "none";
  consult: boolean;
  project?: string;
  isolation: "shared" | "worktree";
  doneWhen?: string;
  expecting?: boolean;
  outputSchema?: HandoffOptions["outputSchema"];
}

export interface JobTurn {
  bot: BotRecord;
  threadId: string;
  generation: string;
  handoffId?: string;
  external?: { begin(brief: string): string };
  personWords: PersonWords;
  attach(path: string): Promise<BotAttachment>;
  assertActive(): void;
  handedOn(job: HandoffView): void;
}

export interface JobAnswer {
  status: number;
  body: Record<string, unknown> & { receipts?: PeerDeliveryReceipt[] };
}

export interface BotJobsDeps {
  store: Pick<Store, "bot" | "pairThread" | "taskByThread" | "activePath">;
  projectFolder: ProjectPlace["named"];
  projectElsewhere: ProjectPlace["elsewhere"];
  startFor: ThreadWorktrees["startFor"];
  coordinator: Coordinator;
  lines: JobLines;
  files: Pick<JobFiles, "copyToBot" | "shown">;
  questions: Pick<ReturnType<typeof createQuestionRouting>, "intoTurn" | "markCardAnswered" | "answerForPerson">;
  resolver(from: BotRecord): Promise<(named: string) => { id: string } | { error: string }>;
  away(botId: string): Teammate | undefined;
  refusal(botId: string, from: { botId: string; threadId: string }): string | undefined;
  outside(threadId: string): boolean;
  inReach(threadId: string, job: HandoffView): boolean;
  answersForPerson(turn: JobTurn, botId: string, threadId: string): boolean;
  ownFolder(cwd: string | null | undefined): string | undefined;
  startedFor(half: TaskRecord, askingThreadId: string): void;
  waitingFor(job: HandoffView): string;
  kickAway(): void;
}

const ENDED: ReadonlySet<string> = new Set(["completed", "failed", "cancelled"]);
export const ended = (job: { status: string }): boolean => ENDED.has(job.status);

const refuse = (status: number, error: string): JobAnswer => ({ status, body: { error } });

export function createBotJobs(deps: BotJobsDeps) {
  const { store, coordinator, lines, files, questions } = deps;
  const nameOf = (botId: string) => store.bot(botId)?.name ?? deps.away(botId)?.name ?? "the other bot";

  const receipt = (job: HandoffView, outcome: PeerDeliveryReceipt["outcome"], detail: string): PeerDeliveryReceipt =>
    peerDeliveryReceipt({ botId: job.botId, botName: nameOf(job.botId), outcome, detail, requestId: job.id });

  const one = (sent: PeerDeliveryReceipt, wakes: boolean): JobAnswer => ({ status: 200, body: { receipts: [sent], message: sent.detail, ...(wakes ? { next: AWAITED_SENT_NEXT } : {}) } });

  async function send(turn: JobTurn, call: JobCall): Promise<JobAnswer> {
    if (!store.taskByThread(turn.bot.id, turn.threadId)) return refuse(403, "The source conversation was removed");
    if (call.consult && call.reply === "none") return refuse(400, "consult asks a question whose answer comes back to you; leave reply out");
    let attached: BotAttachment[];
    try {
      attached = await Promise.all(call.files.map((path) => turn.attach(path)));
    } catch (error) {
      return refuse((error as { status?: number }).status ?? 500, `Nothing was sent. ${(error as Error).message}`);
    }
    turn.assertActive();
    return call.job === undefined ? request(turn, call, attached) : toJob(turn, call, call.job, attached);
  }

  async function toJob(turn: JobTurn, call: JobCall, id: string, attached: BotAttachment[]): Promise<JobAnswer> {
    const job = coordinator.node(id);
    if (!job?.job) return forPerson(turn, call, id);
    if (!deps.inReach(turn.threadId, job)) return refuse(403, OUTSIDE_STAYS_HERE);
    if (job.botId === turn.bot.id && !job.runsOnDevice) return answer(turn, job, call.message, attached);
    if (job.requester.botId !== turn.bot.id) return refuse(403, `Job ${id} is between two other bots.`);
    if (ended(job)) return request(turn, { ...call, botIds: [job.botId], title: call.title ?? jobTitle(job), consult: call.consult || job.mode === "consult" }, attached, job.id);
    const words = newSinceLastHandOver([...store.activePath(job.threadId), { id: job.id, passedOn: job.passedOn }], turn.personWords(passOnToFollowUp));
    const change = { id: randomUUID(), text: call.message, passedOn: words, files: attached.map(jobFile) };
    const took = job.runsOnDevice ? coordinator.change(id, change) ? "sent" : "ended" : await take(job, change);
    if (took === "ended") return toJob(turn, call, id, attached);
    if (job.runsOnDevice) deps.kickAway();
    const name = nameOf(job.botId), title = `job ${id}, "${jobTitle(job)}"`;
    const waits = coordinator.node(id)!;
    const said = took === "read" ? `${name} has it in the turn it is on, as part of ${title}.`
      : waits.status === "waiting" && waits.question !== undefined ? `It is part of ${title} now. ${name} still waits on the person${personOnly(waits.question) ? `, who alone can answer "${waits.question}"` : ""}, and reads this together with their answer.`
      : waits.status === "queued" && !waits.startedAt ? `It is part of ${title} now, which hasn't started yet: ${deps.waitingFor(waits)}.`
      : `${name} reads it next, as part of ${title}.`;
    return one(receipt(job, "injected", said), job.reply === "resume");
  }

  async function forPerson(turn: JobTurn, call: JobCall, threadId: string): Promise<JobAnswer> {
    const target = call.botIds.length === 1 ? store.bot(call.botIds[0]!) : undefined;
    const answered = target && deps.answersForPerson(turn, target.id, threadId)
      ? await questions.answerForPerson({ sender: turn.bot, senderThreadId: turn.threadId, target, threadId, message: call.message }) : undefined;
    if (!answered) return refuse(404, `There is no job "${threadId}": use the id a receipt or a brief gave, or one list_threads shows. A new request takes no job.`);
    return answered.outcome === "failed" ? refuse(409, answered.detail) : one(answered, false);
  }

  function answer(turn: JobTurn, job: HandoffView, text: string, attached: BotAttachment[]): JobAnswer {
    if (turn.handoffId === job.id) return refuse(400, "This turn is that job: your reply when you finish is its answer.");
    const asker = nameOf(job.requester.botId!);
    if (ended(job)) return refuse(409, `Job ${job.id} has ended already, so ${asker} gets nothing more from it. If there is something new, send ${asker} a request of your own.`);
    lines.postAnswer(job, text, attached);
    coordinator.answerFromOtherChat(job.id, text);
    return one(peerDeliveryReceipt({ botId: job.requester.botId!, botName: asker, outcome: "injected", requestId: job.id, detail: `Your answer to job ${job.id}, "${jobTitle(job)}", went to ${asker}. The job is done.` }), false);
  }

  async function take(job: HandoffView, { files: along, ...sent }: { id: string; text: string; passedOn?: PassedOnMessage[]; files?: JobFile[] }): Promise<"read" | "sent" | "ended"> {
    if (coordinator.hasChange(job.id, sent.id)) return "sent";
    const change = { ...sent, text: withNote(sent.text, files.copyToBot(job.botId, jobTitle(job), along)) };
    const from = { botId: job.requester.botId!, name: nameOf(job.requester.botId!) };
    const inTurn = await questions.intoTurn(job, from, change.text, (asked) => coordinator.changeNote(job.id, { ...change, ...(asked ? { asked } : {}) }), () => coordinator.changeNotRead(job.id, sent.id));
    if (!coordinator.change(job.id, change, inTurn)) return "ended";
    if (job.status === "waiting" && coordinator.node(job.id)!.status !== "waiting") questions.markCardAnswered(job, from, change.text);
    lines.said(job, "change", { ...sent, text: files.shown(sent.text, along), ...(inTurn ? { steered: true } : {}) });
    coordinator.tick();
    return inTurn ? "read" : "sent";
  }

  async function folderOn({ owner, device }: Teammate, { bot, threadId }: JobTurn, named: string | undefined, { isolation, consult }: JobCall): Promise<{ placeElsewhere?: JobPlaceElsewhere; note?: string } | { error: string }> {
    const worktree = isolation === "worktree", own = worktree ? deps.ownFolder(store.taskByThread(bot.id, threadId)?.cwd) : undefined;
    const asked = named ?? own;
    const place = consult && !asked ? undefined : await deps.projectElsewhere(threadId, owner, asked);
    if (!place) return worktree ? { error: 'Isolation "worktree" needs a project: name it in project.' } : {};
    if ("notThere" in place) return { note: worksWithout(place.notThere, device) };
    return "error" in place ? place : { placeElsewhere: { project: place.project.id, subfolder: place.subfolder, worktree, checkout: place.checkout } };
  }

  async function folderFor(turn: JobTurn, call: JobCall, away: Teammate | undefined): Promise<{ folder?: JobFolder; placeElsewhere?: JobPlaceElsewhere; note?: string; told?: string } | { error: string }> {
    const named = call.project && call.project.toLowerCase() !== "none" ? call.project : undefined;
    if (call.project && !named) return call.isolation === "worktree" ? { error: 'project "none" is the other bot\'s own folder, which has no worktree: leave project or isolation out.' } : {};
    if (away) return folderOn(away, turn, named, call);
    const place = named ? await deps.projectFolder(turn.threadId, named) : undefined;
    if (place && "error" in place) return place;
    const own = store.taskByThread(turn.bot.id, turn.threadId), cwd = place?.cwd ?? deps.ownFolder(own?.cwd);
    if (call.isolation !== "worktree") return cwd ? { folder: { cwd } } : {};
    const start = await deps.startFor(own, place ?? { cwd });
    return "error" in start ? start : { folder: { cwd: cwd!, makeWorktreeOf: start.from }, told: ` Its worktree: ${start.told}` };
  }

  async function request(turn: JobTurn, call: JobCall, attached: BotAttachment[], redoOf?: string): Promise<JobAnswer> {
    const { bot, threadId } = turn;
    const from = { botId: bot.id, threadId };
    if (!call.title) return refuse(400, "Give the job a title: what it is, in a few words.");
    const botIds: string[] = [], resolve = await deps.resolver(bot);
    for (const named of call.botIds) {
      const resolved = resolve(named);
      if ("error" in resolved) return refuse(403, resolved.error);
      const refusal = resolved.id === bot.id ? "Choose another bot, not yourself" : deps.refusal(resolved.id, from);
      if (refusal) return refuse(403, refusal);
      botIds.push(resolved.id);
    }
    if (!botIds.length) return refuse(400, "Name the bot this goes to in bot_ids, or the job it belongs to in job.");
    if (new Set(botIds).size !== botIds.length) return refuse(400, "bot_ids name the same bot twice: send each bot its job once");
    const folders = new Map<string, { folder?: JobFolder; placeElsewhere?: JobPlaceElsewhere; note?: string; told?: string }>();
    const deviceOf = (botId: string) => deps.away(botId)?.owner ?? "here", askedFor = new Map(botIds.map((botId) => [deviceOf(botId), botId]));
    for (const [device, botId] of askedFor) {
      const folder = await folderFor(turn, call, deps.away(botId));
      if ("error" in folder) return refuse(400, folder.error);
      for (const one of botIds) if (deviceOf(one) === device) folders.set(one, folder);
    }
    const told = [...folders.values()].find((folder) => folder.told)?.told ?? "";
    const nameAsAsked = new Map(botIds.map((id) => [id, nameOf(id)]));
    turn.assertActive();
    const generation = turn.external?.begin(call.message) ?? turn.generation;
    const mode = call.consult ? "consult" : call.reply === "none" ? "notify" : "work";
    const reply = call.reply === "none" ? "none" : turn.external ? "poll" : "resume";
    const outside = deps.outside(threadId), along = attached.map(jobFile);
    const receipts: PeerDeliveryReceipt[] = [], sent: string[] = [], refused: string[] = [];
    for (const botId of botIds) {
      const away = deps.away(botId);
      try {
        const half = away ? undefined : store.pairThread(botId, { botId: bot.id, name: bot.name }, outside);
        if (!away && !half) throw new Error("That bot no longer exists");
        if (half) deps.startedFor(half, threadId);
        const job = coordinator.enqueue(from, generation, turn.handoffId, { botId, threadId: half?.threadId ?? "", ...(away ? { device: away.owner } : {}) }, away ? call.message : withNote(call.message, files.copyToBot(botId, call.title, along)), {
          title: call.title, mode, reply, ...(redoOf ? { redoOf } : {}), folder: folders.get(botId)!.folder, placeElsewhere: folders.get(botId)!.placeElsewhere,
          ...(mode === "consult" ? {} : { passedOn: turn.personWords(passOn) }), ...(call.doneWhen ? { doneWhen: call.doneWhen } : {}),
          ...(call.expecting ? { expecting: true } : {}), ...(call.outputSchema ? { outputSchema: call.outputSchema } : {}), ...(away ? { files: along } : {}),
        });
        turn.handedOn(job);
        if (half) lines.said(job, "request", { id: job.id, text: files.shown(call.message, along), passedOn: job.passedOn });
        sent.push(job.id);
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        refused.push(why);
        receipts.push(peerDeliveryReceipt({ botId, botName: nameAsAsked.get(botId)!, outcome: "failed", detail: why }));
      }
    }
    coordinator.tick();
    deps.kickAway();
    receipts.push(...sent.map((id) => {
      const job = coordinator.node(id)!, away = deps.away(job.botId), note = folders.get(job.botId)!.note;
      const now = away && !away.online ? `${away.device} is off, so ${nameOf(job.botId)} gets it once it is back`
        : away ? `it runs on ${away.device}` : job.status === "queued" ? deps.waitingFor(job) : `${nameOf(job.botId)} started it now`;
      return receipt(job, job.status === "queued" ? "queued" : "started", `Sent to ${nameOf(job.botId)} as job ${id}: "${call.title}". Now: ${now}.${note ? ` ${note}` : ""}`);
    }));
    if (turn.external) coordinator.endTurn(generation, { ok: sent.length > 0, text: sent.length ? "" : refused.join("; ") });
    if (!sent.length) return { status: 409, body: { receipts, error: refused.join("; ") } };
    const after = reply === "none" ? { message: `Sent one way.${told} Nothing comes back and nothing resumes you; continue your turn.` }
      : reply === "poll" ? { message: `${told && `${told.trim()} `}Read each answer with assignment_status (id: a receipt's requestId, or rootId for the whole call), long-polling with wait_ms.`, rootId: generation }
      : { message: `Sent.${told}`, next: AWAITED_SENT_NEXT };
    return { status: 200, body: { receipts, ...after } };
  }

  function stop(askingBotId: string, jobId: string, by: StoppedBy): boolean {
    const job = coordinator.node(jobId);
    if (!job?.job || job.requester.botId !== askingBotId || ended(job)) return false;
    coordinator.cancelAssignment(jobId, by.kind === "person" ? "Stopped by the person" : `Stopped by ${by.name}`, by, true);
    return true;
  }

  return {
    send,
    take,

    admit(botId: string, asker: { botId: string; name: string }, outside: boolean, { files: along, ...job }: JobFromAway): void {
      if (coordinator.node(job.id)) return;
      const half = store.pairThread(botId, asker, outside)!;
      const admitted = coordinator.admit({ botId, threadId: half.threadId }, { ...job, text: withNote(job.text, files.copyToBot(botId, job.title ?? asker.name, along)) });
      lines.said(admitted, "request", { id: admitted.id, text: files.shown(job.text, along), passedOn: admitted.passedOn });
      coordinator.tick();
    },

    stop,

    stopRunningIn(threadId: string): void {
      const job = coordinator.active().find((node) => node.job && node.threadId === threadId && node.status === "running");
      if (job) stop(job.requester.botId!, job.id, { kind: "person" });
    },
  };
}

export type BotJobs = ReturnType<typeof createBotJobs>;
