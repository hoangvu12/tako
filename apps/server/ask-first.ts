import type { ActionKind } from "../../packages/shared/action-kinds.ts";
import { ASK_FIRST_CARDS, type AskFirstCard } from "../../packages/shared/ask-first.ts";
import type { SettingsChange } from "../../packages/shared/settings-change.ts";
import type { ScriptWords } from "../../packages/shared/script-list.ts";
import { newId } from "./contracts.ts";
import type { StoppedRule } from "./permissions/decide.ts";
import { optionCardsForTools } from "./message-db.ts";
import { buildNotification, type Notification } from "./notify.ts";
import type { BotRecord, Store } from "./store.ts";
import { APPROVAL_NOT_ANSWERED } from "./routine-waits.ts";
import { turnWaitedOnPerson } from "./waiting-on-person.ts";

export type AskFirstAnswer = "allow" | "deny";
export type AskFirstRefusal = "deny" | { refused: string };
export type AskFirstGo = "allow" | "allowed-by-full-access" | "allowed-by-second-ai";
export type AskFirstOutcome = AskFirstGo | AskFirstRefusal;
export const NOT_ALLOWED = "The person did not allow this, so nothing changed. Do not ask again in chat unless they bring it up.";
export const READ_ONLY_STEP = "Tako did not do this: this bot is set to Read-only, so it can look but not change anything. Do not try it another way; tell the person in plain words what you would have done, and that they can change this in the bot's settings under Advanced, Access, Approvals.";

export const isRefusal = (asked: AskFirstOutcome | undefined): asked is AskFirstRefusal => asked === "deny" || typeof asked === "object";
export const refusalOf = (asked: AskFirstOutcome | undefined, notAllowed = NOT_ALLOWED): string | null =>
  typeof asked === "object" ? asked.refused : asked === "deny" ? notAllowed : null;

export class CardNotAnswered extends Error {
  readonly status = 403;
}

export interface AskFirstBus {
  store: Store;
  notify?: (notification: Notification | null) => void;
}

export interface AskFirstRequest {
  tool: AskFirstCard;
  kind: ActionKind;
  subject: string;
  change: string;
  input?: unknown;
  identity?: string;
  belongsToBot?: string;
  oncePerScript?: string;
  requestId?: string;
  settingsChange?: SettingsChange;
}

export type AskFirstCardRequest = Omit<AskFirstRequest, "input" | "identity" | "belongsToBot"> & { script?: ScriptWords; held?: string; send?: { key: string }; rule?: StoppedRule };

interface Pending {
  threadId: string;
  messageId: string;
  botId: string;
  store: Store;
  resolve: (answer: AskFirstAnswer) => void;
  reject: (notAnswered: CardNotAnswered) => void;
}

const pending = new Map<string, Pending>();

function settle(entry: Pending, answer: AskFirstAnswer, source: "user" | "system" | "timeout"): void {
  const card = entry.store.messagesFor(entry.threadId).find((message) => message.id === entry.messageId)?.card;
  if (card && !card.answered) entry.store.patchMessage(entry.threadId, entry.messageId, { card: { ...card, answered: answer, dismissed: source !== "user", ...(source === "timeout" ? { expired: true } : {}), ...(card.send && answer === "deny" && source === "user" ? { send: { ...card.send, declined: true as const } } : {}) } });
  const task = entry.store.projectBotForTask(entry.botId, entry.threadId);
  if (turnWaitedOnPerson(task)) entry.store.setTaskActivity(task.id, entry.threadId, "working");
}

export function askFirst(
  bus: AskFirstBus,
  bot: Pick<BotRecord, "id" | "name" | "color" | "avatarUrl" | "notifications">,
  threadId: string,
  ask: AskFirstCardRequest,
  ended: AbortSignal,
): Promise<AskFirstAnswer> {
  const { store } = bus;
  const requestId = ask.requestId ?? newId();
  if (ended.aborted) return Promise.resolve("deny");
  return new Promise<AskFirstAnswer>((resolve, reject) => {
    const message = store.appendMessage(threadId, {
      role: "bot",
      kind: "options",
      card: { title: ask.subject, subtitle: ask.change, options: [ask.script ? "Allow for this script" : "Allow once", "Deny"], requestId, requestType: "permission", tool: ask.tool, actionKind: ask.kind, ...(ask.script ? { script: ask.script } : {}), ...(ask.settingsChange ? { settingsChange: ask.settingsChange } : {}), ...(ask.held ? { held: ask.held } : {}), ...(ask.send ? { send: ask.send } : {}), ...ask.rule },
    });
    const entry: Pending = { threadId, messageId: message.id, botId: bot.id, store, resolve, reject };
    pending.set(requestId, entry);
    ended.addEventListener("abort", () => {
      if (!pending.delete(requestId)) return;
      settle(entry, "deny", "system");
      resolve("deny");
    }, { once: true });
    if (ask.rule?.waitsUntil) setTimeout(() => {
      if (!pending.delete(requestId)) return;
      settle(entry, "deny", "timeout");
      reject(new CardNotAnswered(APPROVAL_NOT_ANSWERED));
    }, ask.rule.waitsUntil - Date.now()).unref();
    const task = store.projectBotForTask(bot.id, threadId);
    if (task?.busy) store.setTaskActivity(bot.id, threadId, "waiting-on-you");
    bus.notify?.(buildNotification("approval", bot, threadId, `${ask.subject}: ${ask.change}`, {
      avatarUrl: bot.avatarUrl,
    }));
  });
}

export function resolveAskFirst(requestId: string, behavior: string | undefined): boolean {
  const entry = pending.get(requestId);
  if (!entry) return false;
  pending.delete(requestId);
  const answer = behavior === "allow" ? "allow" : "deny";
  settle(entry, answer, "user");
  entry.resolve(answer);
  return true;
}

export function closeUnansweredAskFirst(requestId: string, why: string): boolean {
  const entry = pending.get(requestId);
  if (!entry) return false;
  pending.delete(requestId);
  settle(entry, "deny", "system");
  entry.reject(new CardNotAnswered(why));
  return true;
}

export function dismissStaleAskFirstCards(store: Store): number {
  let dismissed = 0;
  for (const { threadId, messageId } of optionCardsForTools(ASK_FIRST_CARDS)) {
    const card = store.messagesFor(threadId).find((message) => message.id === messageId)?.card;
    if (!card?.requestId || card.answered || card.dismissed || pending.has(card.requestId)) continue;
    if (store.patchMessage(threadId, messageId, { card: { ...card, answered: "deny", dismissed: true } })) dismissed += 1;
  }
  return dismissed;
}
