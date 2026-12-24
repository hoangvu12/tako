import type { WireEvent } from "../../../packages/shared/bot-work.ts";
import { listNames } from "../../../packages/shared/place-view.ts";
import { mcpReconnectLine } from "../bot-box/broker-mcp.ts";
import { computerEngineMoveText } from "../computer-engine-removal.ts";
import { computerFreeAfterText, computerParkedText, computerStoppedWaitingText, computerWaitingText, type ComputerHolder, type WaitQueueFact } from "../computer-wait.ts";
import { buildNoticeNotification, type Notification } from "../notify.ts";
import { retryLine } from "../retry-line.ts";
import { serverLine } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";
import { appLine, translatedLine, type AppLine } from "./app-line.ts";
import type { BatchLine } from "./batch-continue.ts";
import type { CarriedOnRow } from "./limit-takeover.ts";

export interface AppLinesDeps {
  store: Pick<Store, "appendMessage" | "patchMessage" | "messagesTail" | "bot" | "taskByThread">;
  language(threadId: string): string | undefined;
  notify(notification: Notification): void;
}

type Row = Omit<Message, "id" | "at">;
type ThreadRef = Message["threadRef"];
type Wait = Extract<WireEvent, { kind: "wait" }>;
type WaitFor = Wait["for"];

type ComputerTrouble = Extract<WireEvent, { kind: "computer" }>["state"];

const OPEN_WAIT_SEARCH_ROWS = 50;

const COMPUTER_TROUBLE: Record<ComputerTrouble, (name: string) => string> = {
  offline: (name) => `${name} is off or asleep`,
  lost: (name) => `Lost contact with ${name}`,
  locked: (name) => `${name} is locked`,
  stopped: (name) => `You pressed Stop on ${name}`,
  interrupted: (name) => `Stopped on ${name}, because you used the mouse or keyboard`,
  failed: (name) => `Stopped on ${name}, because Tako couldn't show its Stop there`,
  "no-app": (name) => `Tako isn't open on ${name}`,
  "older-version": (name) => `Tako on ${name} needs an update`,
  unsupported: (name) => `Bots can't control ${name} yet`,
};

const sameThing = (a: WireEvent, b: WireEvent) => a.kind === b.kind && "state" in a && "state" in b && a.state === b.state;

export function createAppLines({ store, language, notify }: AppLinesDeps) {
  const row = (tool: NonNullable<Message["tool"]>, more: { threadRef?: ThreadRef; event?: WireEvent } = {}): Row =>
    ({ role: "bot", kind: "activity", tool, ...(more.threadRef ? { threadRef: more.threadRef } : {}), ...(more.event ? { event: more.event } : {}) });
  const say = (threadId: string, tag: "notice" | "recovery", line: string | AppLine) => store.appendMessage(threadId, typeof line === "string"
    ? row({ name: `${tag}: ${line}`, ok: true }) : row({ name: `${tag}: ${line.english}`, ok: true }, { event: line.event }));

  const openWait = (threadId: string, what: WaitFor) => store.messagesTail(threadId, OPEN_WAIT_SEARCH_ROWS).messages
    .findLast(({ event, forModel }) => !forModel && event?.kind === "wait" && event.for === what && event.state === "waiting");
  const rewriteOpenWait = (threadId: string, what: WaitFor, name: string, event: WireEvent) => {
    const open = openWait(threadId, what);
    return open ? store.patchMessage(threadId, open.id, { tool: { name, ok: true }, event }) : null;
  };
  const explained = (event: Wait, words: string, saysMore: boolean): WireEvent => saysMore ? appLine(event, words).event : event;
  const hideOpenCloudWait = (threadId: string) => {
    const open = openWait(threadId, "cloud");
    if (open) store.patchMessage(threadId, open.id, { forModel: true });
  };
  const appendOrReplaceRepeat = (append: (row: Row) => Message, threadId: string, next: Row & { event: WireEvent }): Message => {
    const newest = store.messagesTail(threadId, 1).messages.at(-1);
    return newest?.event && sameThing(newest.event, next.event) && store.patchMessage(threadId, newest.id, { tool: next.tool, event: next.event }) || append(next);
  };

  return {
    computerWaiting(threadId: string, holder: ComputerHolder | undefined, queue: WaitQueueFact, threadRef: ThreadRef) {
      const name = computerWaitingText(holder, queue), saysMore = Boolean(holder || queue.position || queue.estimateMs !== undefined);
      return store.appendMessage(threadId, row({ name }, { threadRef, event: explained({ kind: "wait", for: "computer", state: "waiting" }, name, saysMore) }));
    },
    computerWaitEnded(threadId: string, outcome: "acquired" | "parked" | "stopped", holder: ComputerHolder | undefined, waited: { ms: number; maxMs: number }) {
      if (outcome === "parked") {
        const name = computerParkedText(holder, waited.maxMs);
        return rewriteOpenWait(threadId, "computer", name, explained({ kind: "wait", for: "computer", state: "waiting" }, name, true));
      }
      const name = outcome === "acquired" ? computerFreeAfterText(holder, waited.ms) : computerStoppedWaitingText(holder, waited.ms);
      rewriteOpenWait(threadId, "computer", name, explained({ kind: "wait", for: "computer", state: outcome === "acquired" ? "done" : "stopped", ms: waited.ms }, name, Boolean(holder)));
    },
    closeLeftoverWaits(threadId: string) {
      hideOpenCloudWait(threadId);
      const free = { computer: (ms: number) => computerFreeAfterText(undefined, ms), browser: () => serverLine(undefined, "server.browser.free") };
      for (const what of ["computer", "browser"] as const) {
        const open = openWait(threadId, what);
        if (!open) continue;
        const ms = Date.now() - open.at;
        rewriteOpenWait(threadId, what, free[what](ms), { kind: "wait", for: what, state: "done", ms });
      }
    },
    browserWait(threadId: string, line: AppLine, threadRef?: ThreadRef) {
      if (line.event.kind === "wait" && line.event.state !== "waiting") rewriteOpenWait(threadId, "browser", line.english, line.event);
      else store.appendMessage(threadId, row({ name: line.english, ok: true }, { threadRef, event: line.event }));
    },

    appsNotConnected(append: (row: Row) => Message, threadId: string, names: readonly string[]) {
      const { english, event } = appLine({ kind: "app", state: "not-connected", name: listNames(names, language(threadId)) },
        mcpReconnectLine(names), mcpReconnectLine(names, language(threadId)));
      return append(row({ name: english, ok: false }, { event }));
    },
    retrying(append: (row: Row) => Message, event: Parameters<typeof retryLine>[1] & { threadId: string }) {
      const line = appLine({ kind: "ai", state: "retrying" }, retryLine(undefined, event), retryLine(language(event.threadId), event));
      return appendOrReplaceRepeat(append, event.threadId, { ...row({ name: line.english, ok: true }), event: line.event });
    },
    engineNotice(append: (row: Row) => Message, { threadId, message, event, waitOver }: { threadId: string; message: string; event?: WireEvent; waitOver?: true }) {
      if (waitOver) return hideOpenCloudWait(threadId);
      const name = `notice: ${message.slice(0, 400)}`, notice = row({ name, ok: true });
      if (!event) append(notice);
      else if (event.kind !== "wait") appendOrReplaceRepeat(append, threadId, { ...notice, event });
      else if (!rewriteOpenWait(threadId, event.for, name, event)) append({ ...notice, event });
    },

    computerTrouble: (threadId: string, name: string, state: ComputerTrouble) =>
      store.appendMessage(threadId, row({ name: `notice: ${COMPUTER_TROUBLE[state](name)}`, ok: true }, { event: { kind: "computer", state, name } })),

    batch(threadId: string, line: BatchLine) {
      if (line.kind === "paused") say(threadId, "recovery", translatedLine({ kind: "batch", done: line.done, total: line.total, until: line.until },
        language(threadId), "server.batch.paused", { progress: line.progress, minutes: line.minutes }));
    },
    reconnected: (threadId: string) => { store.appendMessage(threadId, row({ name: `recovery: ${serverLine(undefined, "server.reconnect.carryOn")}`, ok: true }, { event: { kind: "ai", state: "reconnected" } })); },

    carriedOn(threadId: string, rows: readonly CarriedOnRow[]) {
      for (const { event, ...tool } of rows) store.appendMessage(threadId, row(tool, { event }));
    },
    backupTried: (threadId: string, names: { failed: string; backup: string; model: string }) =>
      say(threadId, "recovery", appLine({ kind: "ai", state: "switched", name: names.backup },
        `Automatic recovery: ${names.failed} could not start. Trying ${names.backup} · ${names.model} once in this thread.`)),
    backupNote: (threadId: string, line: AppLine) => { say(threadId, "recovery", line); },
    signedOut: (threadId: string, text: string) => store.appendMessage(threadId, row({ name: `notice: ${text}`, ok: true, setup: true })),
    limitWait: (threadId: string, line: AppLine) => { say(threadId, "notice", line); },
    threadModelGone: (threadId: string, gone: string, bot: string, model: string) =>
      say(threadId, "notice", appLine({ kind: "ai", state: "switched", name: model, pickModel: true }, `This thread's model (${gone}) isn't available, so it now uses ${bot}'s model (${model}).`)),
    movedOffAi(move: Parameters<typeof computerEngineMoveText>[0] & { threadId: string }, bot: string, ai: string) {
      const { english, event } = appLine({ kind: "ai", state: "switched", name: ai }, computerEngineMoveText(move, bot, ai));
      return store.appendMessage(move.threadId, row({ name: english, ok: true }, { event }));
    },

    tell(botId: string, threadId: string | undefined, line: string | AppLine, quiet?: boolean) {
      const bot = store.bot(botId);
      if (!bot) return;
      const thread = threadId && store.taskByThread(botId, threadId) ? threadId : bot.threadId;
      say(thread, "notice", line);
      if (!quiet) notify(buildNoticeNotification(bot, thread, typeof line === "string" ? line : line.localized));
    },
  };
}
