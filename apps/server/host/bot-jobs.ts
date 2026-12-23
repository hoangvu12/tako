import { randomUUID } from "node:crypto";

import type { StoppedBy } from "../../../packages/shared/bot-work.ts";
import type { PassedOnMessage } from "../../../packages/shared/wire.ts";
import { inMyFolderCwd } from "../bot-cwd.ts";
import type { Coordinator, HandoffOptions, HandoffView, JobFromAway } from "../coordinator.ts";
import { worktreeBase } from "../helper-worktree.ts";
import { newSinceLastHandOver, passOn, passOnToFollowUp, type PersonWords } from "../passed-on.ts";
import { AWAITED_SENT_NEXT } from "../peer-brief.ts";
import { peerDeliveryReceipt, type PeerDeliveryReceipt } from "../peer-delivery.ts";
import type { JobFolder } from "../runtime/types.ts";
import { personOnly } from "../runtime/questions.ts";
import type { BotRecord, Store, TaskRecord } from "../store.ts";
import type { Teammate } from "../teammates/teammates.ts";
import { jobTitle, type JobLines } from "./job-lines.ts";
import { OUTSIDE_STAYS_HERE } from "./outside-lineage.ts";
import type { createQuestionRouting } from "./question-routing.ts";

export interface JobCall {
  botIds: string[];
  message: string;
  title?: string;
  job?: string;
  reply: "resume" | "none";
  consult: boolean;
  inMyFolder?: boolean;
  isolation: "shared" | "worktree";
  doneWhen?: string;
  expecting?: boolean;
  outputSchema?: HandoffOptions["outputSchema"];
}

/** The turn that sends. */
export interface JobTurn {
  bot: BotRecord;
  threadId: string;
  generation: string;
  handoffId?: string;
  /** A program outside runs this bot: nothing wakes it, so it reads each answer itself. */
  external?: { begin(brief: string): string };
  personWords: PersonWords;
  assertActive(): void;
  handedOn(job: HandoffView): void;
}

export interface JobAnswer {
  status: number;
  body: Record<string, unknown> & { receipts?: PeerDeliveryReceipt[] };
}

export interface BotJobsDeps {
  store: Pick<Store, "bot" | "pairThread" | "taskByThread" | "activePath">;
  dataDir: string;
  coordinator: Coordinator;
  lines: JobLines;
  questions: Pick<ReturnType<typeof createQuestionRouting>, "intoTurn" | "wentOn" | "answerForPerson">;
  resolver(from: BotRecord): Promise<(named: string) => { id: string } | { error: string }>;
  away(botId: string): Teammate | undefined;
  /** Why `from` may not send to this bot. */
  refusal(botId: string, from: { botId: string; threadId: string }): string | undefined;
  /** What the person said to a send that needs their OK first; undefined when it may go. */
  approval(from: BotRecord, threadId: string, botIds: readonly string[], message: string, consult: boolean): Promise<{ granted: boolean } | { refused: JobAnswer }>;
  /** Work that came in from outside runs apart from the two bots' own conversation. */
  outside(threadId: string): boolean;
  mayReach(fromThreadId: string, toThreadId: string): boolean;
  /** A Chief acting for the person may answer the question a bot it manages waits on in this thread. */
  answersForPerson(turn: JobTurn, botId: string, threadId: string): boolean;
  ownFolder(cwd: string | null | undefined): string | undefined;
  startedFor(half: TaskRecord, askingThreadId: string): void;
  waitingFor(job: HandoffView): string;
  kickAway(): void;
}

const ENDED: ReadonlySet<HandoffView["status"]> = new Set(["completed", "failed", "cancelled"]);
export const ended = (job: Pick<HandoffView, "status">): boolean => ENDED.has(job.status);

const refuse = (status: number, error: string): JobAnswer => ({ status, body: { error } });

/** Work bots give each other: each request is a job in the chat between the two, and everything after it goes by its id. */
export function createBotJobs(deps: BotJobsDeps) {
  const { store, coordinator, lines, questions } = deps;
  const nameOf = (botId: string) => store.bot(botId)?.name ?? deps.away(botId)?.name ?? "the other bot";

  const receipt = (job: HandoffView, outcome: PeerDeliveryReceipt["outcome"], detail: string): PeerDeliveryReceipt =>
    peerDeliveryReceipt({ botId: job.botId, botName: nameOf(job.botId), outcome, detail, requestId: job.id });

  const one = (sent: PeerDeliveryReceipt, wakes: boolean): JobAnswer => ({ status: 200, body: { receipts: [sent], message: sent.detail, ...(wakes ? { next: AWAITED_SENT_NEXT } : {}) } });

  async function send(turn: JobTurn, call: JobCall): Promise<JobAnswer> {
    if (!store.taskByThread(turn.bot.id, turn.threadId)) return refuse(403, "The source conversation was removed");
    if (call.consult && call.reply === "none") return refuse(400, "consult asks a question whose answer comes back to you; leave reply out");
    return call.job === undefined ? request(turn, call) : toJob(turn, call, call.job);
  }

  async function toJob(turn: JobTurn, call: JobCall, id: string): Promise<JobAnswer> {
    const job = coordinator.node(id);
    if (!job?.job) return forPerson(turn, call, id);
    if (deps.outside(turn.threadId) && !store.taskByThread(job.botId, job.threadId)?.outside) return refuse(403, OUTSIDE_STAYS_HERE);
    if (job.botId === turn.bot.id && !job.device) return answer(turn, job, call.message);
    if (job.requester.botId !== turn.bot.id) return refuse(403, `Job ${id} is between two other bots.`);
    if (ended(job)) return request(turn, { ...call, botIds: [job.botId], title: call.title ?? jobTitle(job), consult: call.consult || job.mode === "consult" }, job.id);
    const asked = await deps.approval(turn.bot, turn.threadId, [job.botId], call.message, call.consult);
    turn.assertActive();
    if ("refused" in asked) return asked.refused;
    const words = newSinceLastHandOver([...store.activePath(job.threadId), { id: job.id, passedOn: job.passedOn }], turn.personWords(passOnToFollowUp));
    const change = { id: randomUUID(), text: call.message, passedOn: words };
    const took = job.device ? coordinator.change(id, change) && "sent" : await take(job, change);
    if (!took) return toJob(turn, call, id);
    if (job.device) deps.kickAway();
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

  function answer(turn: JobTurn, job: HandoffView, text: string): JobAnswer {
    if (turn.handoffId === job.id) return refuse(400, "This turn is that job: your reply when you finish is its answer.");
    if (!deps.mayReach(turn.threadId, job.threadId)) return refuse(403, OUTSIDE_STAYS_HERE);
    const asker = nameOf(job.requester.botId!);
    if (ended(job)) return refuse(409, `Job ${job.id} has ended already, so ${asker} gets nothing more from it. If there is something new, send ${asker} a request of your own.`);
    lines.answered(job, text);
    coordinator.deliverAnswer(job.id, text);
    return one(peerDeliveryReceipt({ botId: job.requester.botId!, botName: asker, outcome: "injected", requestId: job.id, detail: `Your answer to job ${job.id}, "${jobTitle(job)}", went to ${asker}. The job is done.` }), false);
  }

  /** What the asking bot sent to a job that runs here. Undefined once the job is over. */
  async function take(job: HandoffView, change: { id: string; text: string; passedOn?: PassedOnMessage[] }): Promise<"read" | "sent" | undefined> {
    if (coordinator.hasChange(job.id, change.id)) return "sent";
    const from = { botId: job.requester.botId!, name: nameOf(job.requester.botId!) };
    const inTurn = await questions.intoTurn(job, from, change.text, (asked) => coordinator.changeNote(job.id, { ...change, ...(asked ? { asked } : {}) }));
    if (!coordinator.change(job.id, change, inTurn)) return undefined;
    if (job.status === "waiting" && coordinator.node(job.id)!.status !== "waiting") questions.wentOn(job, from, change.text);
    lines.said(job, "change", { ...change, ...(inTurn ? { steered: true } : {}) });
    coordinator.tick();
    return inTurn ? "read" : "sent";
  }

  async function folderFor(turn: JobTurn, call: JobCall, away: boolean): Promise<{ folder?: JobFolder } | { error: string }> {
    const cwd = store.taskByThread(turn.bot.id, turn.threadId)?.cwd;
    const mine = inMyFolderCwd(call.inMyFolder, cwd, deps.dataDir);
    if (mine.error) return { error: mine.error };
    if ((mine.cwd || call.isolation === "worktree") && away) return { error: "Your folder is on this computer and that bot works on another one: send what it needs in the message." };
    if (call.isolation !== "worktree") return mine.cwd ? { folder: { cwd: mine.cwd } } : {};
    const base = await worktreeBase(deps.ownFolder(cwd));
    return "error" in base ? base : { folder: { cwd: base.repo, worktreeOf: base } };
  }

  async function request(turn: JobTurn, call: JobCall, redoOf?: string): Promise<JobAnswer> {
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
    const folder = await folderFor(turn, call, botIds.some((id) => deps.away(id)));
    if ("error" in folder) return refuse(400, folder.error);
    const asked = await deps.approval(bot, threadId, botIds, call.message, call.consult);
    turn.assertActive();
    if ("refused" in asked) return asked.refused;
    const generation = turn.external?.begin(call.message) ?? turn.generation;
    const mode = call.consult ? "consult" : call.reply === "none" ? "notify" : "work";
    const reply = call.reply === "none" ? "none" : turn.external ? "poll" : "resume";
    const outside = deps.outside(threadId);
    const receipts: PeerDeliveryReceipt[] = [], sent: string[] = [], refused: string[] = [];
    for (const botId of botIds) {
      const away = deps.away(botId);
      try {
        const half = away ? undefined : store.pairThread(botId, { botId: bot.id, name: bot.name }, outside);
        if (!away && !half) throw new Error("That bot no longer exists");
        if (half) deps.startedFor(half, threadId);
        const job = coordinator.enqueue(from, generation, turn.handoffId, { botId, threadId: half?.threadId ?? "", ...(away ? { device: away.owner } : {}) }, call.message, {
          title: call.title, mode, reply, approvalGranted: asked.granted, ...(redoOf ? { redoOf } : {}), ...folder,
          ...(mode === "consult" ? {} : { passedOn: turn.personWords(passOn) }), ...(call.doneWhen ? { doneWhen: call.doneWhen } : {}),
          ...(call.expecting ? { expecting: true } : {}), ...(call.outputSchema ? { outputSchema: call.outputSchema } : {}),
        });
        turn.handedOn(job);
        if (half) lines.said(job, "request", { id: job.id, text: job.text, passedOn: job.passedOn });
        sent.push(job.id);
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        refused.push(why);
        receipts.push(peerDeliveryReceipt({ botId, botName: nameOf(botId), outcome: "failed", detail: why }));
      }
    }
    coordinator.tick();
    deps.kickAway();
    receipts.push(...sent.map((id) => {
      const job = coordinator.node(id)!, away = deps.away(job.botId);
      const now = away && !away.online ? `${away.device} is off, so ${nameOf(job.botId)} gets it once it is back`
        : away ? `it runs on ${away.device}` : job.status === "queued" ? deps.waitingFor(job) : `${nameOf(job.botId)} started it now`;
      return receipt(job, job.status === "queued" ? "queued" : "started", `Sent to ${nameOf(job.botId)} as job ${id}: "${call.title}". Now: ${now}.`);
    }));
    if (turn.external) coordinator.endTurn(generation, { ok: sent.length > 0, text: sent.length ? "" : refused.join("; ") });
    if (!sent.length) return { status: 409, body: { receipts, error: refused.join("; ") } };
    const after = reply === "none" ? { message: "Sent one way. Nothing comes back and nothing resumes you; continue your turn." }
      : reply === "poll" ? { message: "Read each answer with assignment_status (id: a receipt's requestId, or rootId for the whole call), long-polling with wait_ms.", rootId: generation }
      : { message: "Sent.", next: AWAITED_SENT_NEXT };
    return { status: 200, body: { receipts, ...after } };
  }

  return {
    send,
    take,

    admit(botId: string, asker: { botId: string; name: string }, outside: boolean, job: JobFromAway): HandoffView {
      const half = store.pairThread(botId, asker, outside)!;
      const admitted = coordinator.admit({ botId, threadId: half.threadId }, job);
      lines.said(admitted, "request", { id: admitted.id, text: admitted.text, passedOn: admitted.passedOn });
      coordinator.tick();
      return coordinator.node(admitted.id)!;
    },

    /** Ends one job and the subagents it opened; the bot that asked takes no turn for it. */
    stop(askingBotId: string, jobId: string, by: StoppedBy): boolean {
      const job = coordinator.node(jobId);
      if (!job?.job || job.requester.botId !== askingBotId || ended(job)) return false;
      coordinator.cancelAssignment(jobId, by.kind === "person" ? "Stopped by the person" : `Stopped by ${by.name}`, by, true);
      return true;
    },
  };
}

export type BotJobs = ReturnType<typeof createBotJobs>;
