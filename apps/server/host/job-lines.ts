import type { BotRef, WireBotJob, WireOpenBotJob } from "../../../packages/shared/bot-work.ts";
import { openPersonWait } from "../../../packages/shared/person-wait.ts";
import { redactSecretsInText } from "../../../packages/shared/redact.ts";
import type { HandoffView } from "../coordinator.ts";
import { escapeNotes } from "../peer-provenance.ts";
import type { Message, Store } from "../store.ts";
import { CARD_ROWS } from "./person-waits.ts";

const WHY_MAX = 2_000;

export interface JobNeeds {
  state: "needs-answer" | "needs-ok";
  at: NonNullable<WireBotJob["at"]>;
}

export interface JobLinesDeps {
  store: Pick<Store, "taskByThread" | "tasks" | "messagesFor" | "activePath" | "appendMessage" | "patchMessage" | "patchTask" | "botByThread" | "onChange">;
  active(): HandoffView[];
  name(botId: string): string | undefined;
  mainThread(botId: string): string | undefined;
  online(deviceId: string): boolean;
  /** What the Device that runs this job says the person has to do for it. */
  needsAway(jobId: string): JobNeeds | undefined;
  /** Why the asking bot may not have this answer. */
  withheld(job: HandoffView): string | undefined;
}

type Part = Extract<NonNullable<Message["jobPart"]>["part"], "request" | "change">;

const ENDED: ReadonlySet<WireBotJob["state"]> = new Set(["replied", "failed", "withheld", "stopped"]);

export const jobTitle = (job: Pick<HandoffView, "title" | "text">): string =>
  job.title ?? redactSecretsInText(job.text).replace(/\s+/g, " ").trim().slice(0, 60);

/** What the main chat of the bot that got a job reads for its line there. */
export const receivedJobText = ({ id, peer, title }: Pick<WireBotJob, "id" | "peer" | "title">): string =>
  `[Job ${id} from ${escapeNotes(peer.name)}: "${escapeNotes(title)}". It runs in your chat with ${escapeNotes(peer.name)}, where the person can't write: what they say about it here is for that job. list_threads has its state and who works on it.]`;

/** A job's one line in the chat that asked and one in the main chat of the bot that got it, and its rows in the chat
 * between the two. */
export function createJobLines(deps: JobLinesDeps) {
  const { store } = deps;

  const outside = (job: HandoffView): boolean => store.taskByThread(job.botId, job.threadId)?.outside === true;
  const asker = (job: HandoffView): BotRef => {
    const botId = job.requester.botId!;
    return { botId, name: deps.name(botId) ?? store.taskByThread(job.botId, job.threadId)?.openedBy?.name ?? "" };
  };
  const worker = (job: HandoffView): BotRef => ({ botId: job.botId, name: deps.name(job.botId) ?? "" });

  /** The threads its work runs in: the chat between the two bots while a turn of it runs, and all it opened. */
  function threadsOf(job: HandoffView): string[] {
    const found = job.status === "running" ? [job.threadId] : [];
    const opened = store.tasks(job.botId);
    const from = new Set(opened.filter((task) => task.openedBy?.delegationId === job.id).map((task) => task.threadId));
    for (let size = 0; size !== from.size;) {
      size = from.size;
      for (const task of opened) if (from.has(task.openedBy?.threadId ?? task.parent?.threadId ?? "")) from.add(task.threadId);
    }
    return [...found, ...from];
  }

  function needs(job: HandoffView): JobNeeds | undefined {
    if (job.device) return deps.needsAway(job.id);
    if (job.decide) return undefined;
    for (const threadId of [...(job.status === "waiting" && (job.question !== undefined || job.cards?.length) ? [job.threadId] : []), ...threadsOf(job)]) {
      const rows = store.activePath(threadId).filter((row) => !row.jobPart || row.jobPart.id === job.id || job.cards?.includes(row.id));
      const wait = openPersonWait(rows);
      if (wait) return { state: wait.kind === "approval" || wait.kind === "review" ? "needs-ok" : "needs-answer", at: { botId: job.botId, threadId, messageId: wait.messageId } };
    }
    return undefined;
  }

  function stateOf(job: HandoffView): Pick<WireBotJob, "state" | "at" | "why" | "stoppedBy"> {
    if (job.status === "completed") {
      const why = deps.withheld(job);
      return why ? { state: "withheld", why } : { state: "replied" };
    }
    if (job.status === "failed") return { state: "failed", why: redactSecretsInText(job.result.trim()).slice(0, WHY_MAX) };
    if (job.status === "cancelled") return { state: "stopped", stoppedBy: job.stoppedBy ?? { kind: "person" } };
    if (job.status === "queued" && !job.startedAt) return { state: job.device && !deps.online(job.device) ? "offline" : "waiting" };
    return needs(job) ?? { state: "working" };
  }

  /** False when the line said so already. */
  function put(threadId: string, line: WireBotJob): boolean {
    const shown = store.messagesFor(threadId).findLast((row) => row.botJob?.id === line.id && row.botJob.side === line.side);
    if (!shown) store.appendMessage(threadId, { role: "bot", kind: "activity", botJob: line });
    else if (ENDED.has(shown.botJob!.state) || JSON.stringify(shown.botJob) === JSON.stringify(line)) return false;
    else store.patchMessage(threadId, shown.id, { botJob: line });
    return true;
  }

  function sync(job: HandoffView): void {
    if (!job.job || !job.requester.botId) return;
    const state = stateOf(job);
    const line = { id: job.id, title: jobTitle(job), ...state, ...(job.redoOf ? { redoOf: job.redoOf } : {}) };
    if (state.at?.threadId === job.threadId && !job.device) {
      const card = store.messagesFor(job.threadId).find((row) => row.id === state.at!.messageId);
      if (card && !card.jobPart) store.patchMessage(job.threadId, card.id, { jobPart: { id: job.id, part: "question" } });
    }
    const { botId, threadId, device } = job.requester;
    if (!device && store.taskByThread(botId!, threadId!)) {
      const news = put(threadId!, { ...line, side: "asked", peer: worker(job) });
      if (news && state.at) store.patchTask(botId!, threadId!, { unread: true });
    }
    const main = job.device || outside(job) ? undefined : deps.mainThread(job.botId);
    if (main) put(main, { ...line, side: "received", peer: asker(job) });
  }

  /** The job whose work runs in this thread, however deep. */
  function jobIn(threadId: string): HandoffView | undefined {
    const bot = store.botByThread(threadId);
    const active = deps.active();
    const seen = new Set<string>();
    for (let at: string | undefined = threadId; bot && at && !seen.has(at);) {
      seen.add(at);
      const task = store.taskByThread(bot.id, at);
      const job = active.find((one) => one.id === task?.openedBy?.delegationId || (one.job && one.threadId === at && one.status === "running"));
      if (job) return job;
      at = task?.openedBy?.threadId ?? task?.parent?.threadId;
    }
    return undefined;
  }

  store.onChange((change) => {
    if ((change.type !== "message" && change.type !== "message.patch") || !CARD_ROWS.has(change.message.kind)) return;
    // A card answered in the tick it comes up asks nobody.
    setImmediate(() => {
      const job = jobIn(change.threadId);
      if (job) sync(job);
    });
  });

  return {
    sync,
    needs,
    stateOf,

    /** The brief, and what the asking bot sent after it, as that bot's own words in the chat between the two. */
    said(job: HandoffView, part: Part, message: { id: string; text: string; passedOn?: Message["passedOn"]; steered?: true }): void {
      if (store.messagesFor(job.threadId).some((row) => row.sendId === message.id)) return;
      store.appendMessage(job.threadId, { role: "user", kind: "text", text: message.text, sendId: message.id, peerAsk: asker(job), jobPart: { id: job.id, part },
        ...(message.passedOn?.length ? { passedOn: message.passedOn } : {}), ...(message.steered ? { steered: true } : {}) });
    },

    /** The answer the bot sent from another of its chats. */
    answeredFrom(job: HandoffView, text: string, attachments: NonNullable<Message["attachments"]>): void {
      store.appendMessage(job.threadId, { role: "bot", kind: "text", text, turnTerminal: true, jobPart: { id: job.id, part: "answer" }, ...(attachments.length ? { attachments } : {}) });
    },

    /** Marks the reply that answered the job. */
    answered(job: HandoffView): Message | undefined {
      const since = job.startedAt ?? job.createdAt;
      const reply = store.activePath(job.threadId).findLast((row) => row.role === "bot" && row.kind === "text" && row.turnTerminal && row.at >= since);
      return reply && !reply.jobPart ? store.patchMessage(job.threadId, reply.id, { jobPart: { id: job.id, part: "answer" } }) ?? undefined : reply;
    },

    /** So a later turn in the chat between the two doesn't go on with it. */
    stopped(job: HandoffView): void {
      const who = job.stoppedBy?.kind === "bot" ? `@${job.stoppedBy.name}` : "the person";
      store.appendMessage(job.threadId, { role: "bot", kind: "activity", forModel: true, jobPart: { id: job.id, part: "answer" },
        text: `[Job ${job.id}, "${escapeNotes(jobTitle(job))}", was stopped by ${who}. Its work is over: don't go on with it.]` });
    },

    openJobs(threadId: string): WireOpenBotJob[] {
      return deps.active().filter((job) => job.job && !job.requester.device && job.requester.threadId === threadId).flatMap((job) => {
        const { state } = stateOf(job);
        return ENDED.has(state) ? [] : [{ id: job.id, peer: worker(job), title: jobTitle(job), startedAt: job.createdAt, state: state as WireOpenBotJob["state"] }];
      });
    },
  };
}

export type JobLines = ReturnType<typeof createJobLines>;
