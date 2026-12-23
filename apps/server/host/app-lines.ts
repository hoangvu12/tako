// What the app itself says in a chat, not a bot: a wait, another AI taking over, an app that didn't connect.
import { mcpReconnectLine } from "../bot-box/broker-mcp.ts";
import { computerEngineMoveText } from "../computer-engine-removal.ts";
import { computerFreeAfterText, computerParkedText, computerStoppedWaitingText, computerWaitingText, type ComputerHolder, type WaitQueueFact } from "../computer-wait.ts";
import { buildNoticeNotification, type Notification } from "../notify.ts";
import { retryLine } from "../retry-line.ts";
import { serverLine } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";
import type { BatchLine } from "./batch-continue.ts";
import type { CarriedOnRow } from "./limit-takeover.ts";

export interface AppLinesDeps {
  store: Pick<Store, "appendMessage" | "bot" | "taskByThread">;
  language(threadId: string): string | undefined;
  notify(notification: Notification): void;
}

type Row = Omit<Message, "id" | "at">;
type ThreadRef = Message["threadRef"];

export function createAppLines({ store, language, notify }: AppLinesDeps) {
  const row = (tool: NonNullable<Message["tool"]>, threadRef?: ThreadRef): Row => ({ role: "bot", kind: "activity", tool, ...(threadRef ? { threadRef } : {}) });
  const notice = (threadId: string, text: string) => store.appendMessage(threadId, row({ name: `notice: ${text}`, ok: true }));
  const recovery = (threadId: string, text: string) => store.appendMessage(threadId, row({ name: `recovery: ${text}`, ok: true }));

  return {
    computerWaiting: (threadId: string, holder: ComputerHolder | undefined, queue: WaitQueueFact, threadRef: ThreadRef) =>
      store.appendMessage(threadId, row({ name: computerWaitingText(holder, queue) }, threadRef)),
    computerWaitEnded(threadId: string, outcome: "acquired" | "parked" | "stopped", holder: ComputerHolder | undefined, waited: { ms: number; maxMs: number }, threadRef: ThreadRef) {
      const text = outcome === "acquired"
        ? computerFreeAfterText(holder, waited.ms)
        : outcome === "parked"
          ? computerParkedText(holder, waited.maxMs)
          : computerStoppedWaitingText(holder, waited.ms);
      return store.appendMessage(threadId, row({ name: text, ok: true }, threadRef));
    },
    browserWait: (threadId: string, text: string, threadRef?: ThreadRef) => { store.appendMessage(threadId, row({ name: text, ok: true }, threadRef)); },

    appsNotConnected: (append: (row: Row) => Message, threadId: string, names: readonly string[]) =>
      append(row({ name: mcpReconnectLine(names, language(threadId)), ok: false })),
    retrying: (append: (row: Row) => Message, event: Parameters<typeof retryLine>[1] & { threadId: string }) =>
      append(row({ name: retryLine(language(event.threadId), event), ok: true })),
    engineNotice: (append: (row: Row) => Message, event: { message: string }) =>
      append(row({ name: `notice: ${event.message.slice(0, 400)}`, ok: true })),

    batch(threadId: string, line: BatchLine) {
      if (line.kind === "paused") recovery(threadId, serverLine(language(threadId), "server.batch.paused", { progress: line.progress, minutes: line.minutes ?? 1 }));
    },
    reconnected: (threadId: string) => { recovery(threadId, serverLine(language(threadId), "server.reconnect.carryOn")); },

    carriedOn(threadId: string, rows: readonly CarriedOnRow[]) {
      for (const tool of rows) store.appendMessage(threadId, row(tool));
    },
    backupTried: (threadId: string, names: { failed: string; backup: string; model: string }) =>
      recovery(threadId, `Automatic recovery: ${names.failed} could not start. Trying ${names.backup} · ${names.model} once in this thread.`),
    backupNote: recovery,
    signedOut: (threadId: string, text: string) => store.appendMessage(threadId, row({ name: `notice: ${text}`, ok: true, setup: true })),
    limitWait: (threadId: string, text: string) => { notice(threadId, text); },
    threadModelGone: (threadId: string, gone: string, bot: string, model: string) =>
      notice(threadId, `This thread's model (${gone}) isn't available, so it now uses ${bot}'s model (${model}).`),
    movedOffAi: (move: Parameters<typeof computerEngineMoveText>[0] & { threadId: string }, bot: string, ai: string) =>
      store.appendMessage(move.threadId, row({ name: computerEngineMoveText(move, bot, ai), ok: true })),

    tell(botId: string, threadId: string | undefined, text: string, quiet?: boolean) {
      const bot = store.bot(botId);
      if (!bot) return;
      const thread = threadId && store.taskByThread(botId, threadId) ? threadId : bot.threadId;
      notice(thread, text);
      if (!quiet) notify(buildNoticeNotification(bot, thread, text));
    },
  };
}
