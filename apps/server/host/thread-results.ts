import { conversationsDb } from "../message-db.ts";
import type { WorkOrigin } from "../peer-provenance.ts";
import { lastOutcome, STOPPED_BY_PERSON, stoppedByPerson } from "../remote-threads/remote-threads.ts";
import type { OpenedLines } from "./opened-lines.ts";
import { NOTHING_DELIVERED } from "../thread-result-log.ts";
import { hasQueuedSteeredMessages, queuedThreadPosition } from "../steer-queue.ts";
import type { BotRecord, Store, TaskRecord } from "../store.ts";

export interface ThreadOutcome { messageId: string; ok: boolean; result: string }

export interface ThreadResultsDeps {
  store: Pick<Store, "bots" | "bot" | "activePath" | "onChange" | "taskByThread">;
  hostedBots(): BotRecord[];
  answersElsewhere(threadId: string): boolean;
  busy(botId: string, threadId: string): boolean;
  awaitsAnswerOrHandOff(threadId: string): boolean;
  workUnder(botId: string, threadId: string): boolean;
  deliver(bot: BotRecord, task: TaskRecord, parentThreadId: string, outcome: ThreadOutcome, accepted: () => void, origin?: WorkOrigin): void;
  lines: Pick<OpenedLines, "set" | "ended">;
  wentQuiet(): void;
}

export const openedOnItself = (bot: BotRecord, task: TaskRecord) => task.openedBy?.botId === bot.id && task.openedBy.threadId ? task.openedBy.threadId : undefined;

const QUIET_BEFORE_LOST_MS = 5_000;

const lastRecorded = (threadId: string) =>
  (conversationsDb().prepare("SELECT message_id FROM thread_results WHERE thread_id = ? ORDER BY at DESC, rowid DESC LIMIT 1").get(threadId) as { message_id: string } | undefined)?.message_id;

function record(botId: string, threadId: string, parentThreadId: string, outcome: ThreadOutcome, origin?: WorkOrigin): boolean {
  const added = conversationsDb().prepare("INSERT OR IGNORE INTO thread_results (thread_id, message_id, bot_id, parent_thread, ok, result, origin, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(threadId, outcome.messageId, botId, parentThreadId, outcome.ok ? 1 : 0, outcome.result, origin ? JSON.stringify(origin) : null, Date.now());
  return added.changes > 0;
}

const markOwed = (botId: string, threadId: string, parentThreadId: string, origin: WorkOrigin) =>
  void conversationsDb().prepare("INSERT OR IGNORE INTO thread_results (thread_id, message_id, bot_id, parent_thread, ok, result, origin, at, delivered_at) VALUES (?, ?, ?, ?, 1, '', ?, ?, ?)")
    .run(threadId, NOTHING_DELIVERED, botId, parentThreadId, JSON.stringify(origin), Date.now(), Date.now());

const markDelivered = (threadId: string, messageId: string) =>
  void conversationsDb().prepare("UPDATE thread_results SET delivered_at = ? WHERE thread_id = ? AND message_id = ? AND delivered_at IS NULL").run(Date.now(), threadId, messageId);

export function createThreadResults(deps: ThreadResultsDeps) {
  const { store } = deps;
  const bootAt = Date.now();
  const watched = new Map<string, { botId: string; origin?: WorkOrigin; deliveredThrough?: string }>();
  const unsettled = new Set<string>();
  const starting = new Set<string>();
  const quietSince = new Map<string, number>();
  for (const bot of [...store.bots, ...deps.hostedBots()]) for (const task of bot.tasks ?? []) {
    if (!openedOnItself(bot, task) || task.archivedAt !== undefined || deps.answersElsewhere(task.threadId)) continue;
    const deliveredThrough = lastRecorded(task.threadId);
    watched.set(task.threadId, { botId: bot.id, ...(deliveredThrough ? { deliveredThrough } : {}) });
    if (deliveredThrough) unsettled.add(task.threadId);
  }

  const live = (botId: string, task: TaskRecord) => starting.has(task.threadId) || task.activity === "waiting-on-you" || deps.awaitsAnswerOrHandOff(task.threadId) || deps.busy(botId, task.threadId)
    || queuedThreadPosition(botId, task.threadId) !== null || hasQueuedSteeredMessages(botId, task.threadId);

  function quietFrom(threadId: string): number {
    const since = quietSince.get(threadId) ?? Date.now();
    if (!quietSince.has(threadId)) setTimeout(() => {
      deps.wentQuiet();
      const job = watched.get(threadId), opener = job && store.taskByThread(job.botId, threadId)?.openedBy?.threadId;
      if (opener && whyLost(threadId)) deps.lines.ended(opener, threadId, { ok: false, stopped: false });
    }, QUIET_BEFORE_LOST_MS).unref();
    quietSince.set(threadId, since);
    return since;
  }

  function whyLost(threadId: string): string | undefined {
    const job = watched.get(threadId), task = job && store.taskByThread(job.botId, threadId);
    if (unsettled.has(threadId) || (task && live(job.botId, task)) || Date.now() - quietFrom(threadId) < QUIET_BEFORE_LOST_MS) return undefined;
    if (!task) return "it was deleted";
    return stoppedByPerson(store.activePath(threadId)) ? STOPPED_BY_PERSON : "it stopped before it answered";
  }

  function hand(bot: BotRecord, task: TaskRecord, parentThreadId: string, outcome: ThreadOutcome, origin?: WorkOrigin): void {
    deps.deliver(bot, task, parentThreadId, outcome, () => markDelivered(task.threadId, outcome.messageId), origin);
  }

  function settle(): void {
    for (const [threadId, job] of watched) {
      const bot = store.bot(job.botId);
      const task = bot && store.taskByThread(job.botId, threadId);
      const parentThreadId = bot && task && openedOnItself(bot, task);
      if (!parentThreadId) {
        watched.delete(threadId);
        unsettled.delete(threadId);
        quietFrom(threadId);
        continue;
      }
      if (live(job.botId, task)) {
        if (!unsettled.has(threadId)) deps.lines.set(parentThreadId, threadId, { state: "running" });
        unsettled.add(threadId);
        quietSince.delete(threadId);
        continue;
      }
      if (!unsettled.has(threadId) || deps.workUnder(job.botId, threadId)) continue;
      unsettled.delete(threadId);
      const path = store.activePath(threadId);
      const outcome = lastOutcome(path, job.deliveredThrough ?? path.findLast((row) => row.at <= bootAt)?.id);
      if (!outcome) {
        if (stoppedByPerson(path)) deps.lines.ended(parentThreadId, threadId, { ok: false, stopped: true });
        quietFrom(threadId);
        settleSoon();
        continue;
      }
      job.deliveredThrough = outcome.messageId;
      deps.lines.ended(parentThreadId, threadId, { ok: outcome.ok, stopped: false });
      if (record(job.botId, threadId, parentThreadId, outcome, job.origin)) hand(bot, task, parentThreadId, outcome, job.origin);
    }
  }

  function replayUndelivered(): void {
    const rows = conversationsDb().prepare("SELECT thread_id, message_id, bot_id, parent_thread, ok, result, origin FROM thread_results WHERE delivered_at IS NULL ORDER BY at").all() as Array<{ thread_id: string; message_id: string; bot_id: string; parent_thread: string; ok: number; result: string; origin: string | null }>;
    for (const row of rows) {
      const bot = store.bot(row.bot_id);
      const task = bot && store.taskByThread(row.bot_id, row.thread_id);
      if (!bot || !task || openedOnItself(bot, task) !== row.parent_thread) {
        markDelivered(row.thread_id, row.message_id);
        continue;
      }
      hand(bot, task, row.parent_thread, { messageId: row.message_id, ok: row.ok === 1, result: row.result }, row.origin ? JSON.parse(row.origin) as WorkOrigin : undefined);
    }
  }

  let settling = false;
  function settleSoon(): void {
    if (settling || !watched.size) return;
    settling = true;
    setImmediate(() => {
      settling = false;
      settle();
    });
  }
  store.onChange(settleSoon);
  setImmediate(() => {
    replayUndelivered();
    settle();
  });

  return {
    settleSoon,
    watchAgain(botId: string, threadId: string): void {
      const bot = store.bot(botId), task = bot && store.taskByThread(botId, threadId);
      if (!bot || !task || !openedOnItself(bot, task) || deps.answersElsewhere(threadId)) return;
      watched.set(threadId, { botId, deliveredThrough: store.activePath(threadId).at(-1)?.id });
    },
    async open<S extends { state: string }>(botId: string, threadId: string, parentThreadId: string, origin: WorkOrigin, start: () => Promise<S>): Promise<S> {
      const job: { botId: string; origin: WorkOrigin; deliveredThrough?: string } = { botId, origin };
      watched.set(threadId, job);
      unsettled.add(threadId);
      markOwed(botId, threadId, parentThreadId, origin);
      starting.add(threadId);
      const started = await start().finally(() => starting.delete(threadId));
      const failure = started.state === "failed" ? store.activePath(threadId).at(-1) : undefined;
      if (failure) {
        job.deliveredThrough = failure.id;
        unsettled.delete(threadId);
        record(botId, threadId, parentThreadId, { messageId: failure.id, ok: false, result: "" }, origin);
        markDelivered(threadId, failure.id);
        deps.lines.ended(parentThreadId, threadId, { ok: false, stopped: false });
      }
      settleSoon();
      return started;
    },
    owed: (threadId: string): boolean => unsettled.has(threadId),
    whyLost,
    owes(parentThreadId: string): boolean {
      return [...unsettled].some((threadId) => {
        const job = watched.get(threadId);
        return job !== undefined && store.taskByThread(job.botId, threadId)?.openedBy?.threadId === parentThreadId;
      });
    },
  };
}
