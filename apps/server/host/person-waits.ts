import { openPersonWait, personWait, restingOnPerson, type PersonWait } from "../../../packages/shared/person-wait.ts";
import type { Notification } from "../../../packages/shared/notification.ts";
import { NEEDS_YOU_WINDOW_MS } from "../../../packages/shared/today.ts";
import { buildNotification } from "../notify.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";

export interface PersonWaitsDeps {
  store: Pick<Store, "activePath" | "botByThread" | "setTaskActivity" | "taskByThread" | "onChange">;
  notify(notification: Notification | null): void;
  threadsWithCards(since: number): readonly string[];
  settle?(threadId: string): void;
  now?: () => number;
}

const NOTIFIED_ELSEWHERE: ReadonlySet<PersonWait["kind"]> = new Set(["question", "approval"]);
export const CARD_ROWS: ReadonlySet<Message["kind"]> = new Set(["secret", "signin", "connector", "options"]);

export function createPersonWaits(deps: PersonWaitsDeps) {
  const { store } = deps;
  const now = deps.now ?? Date.now;
  const resting = new Map<string, PersonWait>();
  const withCards = new Set<string>();

  const restsOn = (threadId: string, turnStartedAt?: number): PersonWait | undefined => {
    const wait = restingOnPerson(store.activePath(threadId), turnStartedAt);
    return wait && now() - wait.at < NEEDS_YOU_WINDOW_MS ? wait : undefined;
  };

  function show(threadId: string, wait: PersonWait | undefined): void {
    const bot = store.botByThread(threadId);
    const task = bot ? store.taskByThread(bot.id, threadId) : null;
    if (!bot || !task || task.busy) return;
    if (wait && (task.activity ?? "idle") === "idle") store.setTaskActivity(bot.id, threadId, "waiting-on-you", true);
    else if (!wait && task.activity === "waiting-on-you") store.setTaskActivity(bot.id, threadId, "idle");
  }

  function refresh(threadId: string): void {
    deps.settle?.(threadId);
    const wait = restsOn(threadId);
    if (wait) resting.set(threadId, wait);
    else resting.delete(threadId);
    show(threadId, wait);
  }

  function announce(threadId: string, messageId: string): void {
    const message = store.activePath(threadId).find((row) => row.id === messageId);
    const wait = message && personWait(message);
    if (!wait || NOTIFIED_ELSEWHERE.has(wait.kind)) return;
    const detail = message.secret ? message.secret.reason ?? message.secret.description
      : message.signIn?.check ? serverLine(conversationLanguage(threadId), "server.notify.humanCheckBody")
      : message.signIn ? message.signIn.reason ?? serverLine(conversationLanguage(threadId), "server.notify.openToSignIn", { site: wait.label })
        : message.connector?.description ?? wait.label;
    deps.notify(cardNotification(threadId, wait, detail, message.signIn?.check === true));
  }

  function cardNotification(threadId: string, wait: PersonWait, detail: string, check = false): Notification | null {
    const bot = store.botByThread(threadId);
    if (!bot) return null;
    const extra = { avatarUrl: bot.avatarUrl };
    const target = { ...bot, threadId };
    switch (wait.kind) {
      case "password": return buildNotification("secret", target, threadId, detail, { ...extra, label: wait.label });
      case "sign-in": return buildNotification("sign-in", target, threadId, detail, { ...extra, site: wait.label, ...(check ? { check } : {}) });
      case "connect": return buildNotification("sign-in", target, threadId, detail, { ...extra, app: wait.label });
      case "question": return buildNotification("question", target, threadId, detail, extra);
      default: return buildNotification("approval", target, threadId, detail, extra);
    }
  }

  store.onChange((change) => {
    if (change.type === "message" || change.type === "message.patch") {
      if (!CARD_ROWS.has(change.message.kind)) return;
      withCards.add(change.threadId);
      refresh(change.threadId);
      if (change.type === "message") setImmediate(() => announce(change.threadId, change.message.id));
    } else if (change.type === "thread") {
      if (withCards.has(change.threadId)) refresh(change.threadId);
    } else if (change.type === "thread.deleted") {
      withCards.delete(change.threadId);
      resting.delete(change.threadId);
    } else if (change.type === "bot") {
      for (const threadId of resting.keys()) {
        const task = store.taskByThread(change.botId, threadId);
        if (task && !task.busy) refresh(threadId);
      }
    }
  });

  return {
    boot(): void {
      for (const threadId of deps.threadsWithCards(now() - NEEDS_YOU_WINDOW_MS)) {
        withCards.add(threadId);
        refresh(threadId);
      }
    },
    waiting(): Array<PersonWait & { threadId: string; botId: string }> {
      return [...resting].flatMap(([threadId, wait]) => {
        const bot = store.botByThread(threadId);
        return bot ? [{ ...wait, threadId, botId: bot.id }] : [];
      }).sort((a, b) => b.at - a.at);
    },
    open: (threadId: string): PersonWait | undefined => openPersonWait(store.activePath(threadId)),
    atTurnEnd(threadId: string, turnStartedAt: number | undefined): boolean {
      return restsOn(threadId, turnStartedAt) !== undefined;
    },
  };
}
