// Asking before a bot uses the person's own computer. When a turn reaches this computer without the person having
// picked it as the place, its first screen call waits on one plain card, Allow once or Deny, at every approval level
// except Full access ("Just do it"), which is the person's grant to act without asking. The answer covers that turn
// only. Pending asks live in memory; a card left by a previous run is closed.
import { newId } from "./contracts.ts";
import { optionCardsForTools } from "./message-db.ts";
import { buildNotification, type Notification } from "./notify.ts";
import type { BotRecord, Store } from "./store.ts";
import { turnWaitedOnPerson } from "./waiting-on-person.ts";
import type { ComputerAnswer, ComputerQuestion } from "../../packages/shared/computer-use.ts";
import type { OptionCardData } from "../../packages/shared/wire.ts";
import {
  cleanAppName,
  cleanSiteName,
  computerQuestionText,
  YOUR_COMPUTER_TOOL,
  yourComputerQuestion,
  yourComputerText,
  type YourComputerCall,
} from "../../packages/shared/your-computer.ts";

export interface YourComputerBus {
  store: Store;
  notify?: (notification: Notification | null) => void;
}

export const YOUR_COMPUTER_WAITING =
  "Tako is asking the person whether you may use their own computer, and they have not answered yet, so this call was NOT performed and nothing happened on their screen. Do not ask them again in chat: the question is already in front of them. To keep waiting, take a screenshot (each call waits up to 45 seconds); meanwhile you may work on anything that does not need their computer.";

/** The claim fails with this, so the turn is told why without a failed-turn row: the person chose, nothing broke. */
export const YOUR_COMPUTER_DECLINED =
  "the person said no to using their own computer. Finish without it: use your own browser, a cloud computer or a connected app, or give them the links to do it themselves";
const YOUR_COMPUTER_ENDED = "the request ended before the person answered whether you may use their computer";

export class YourComputerDeclined extends Error {
  readonly declined = true;
  constructor(message: string) {
    super(message);
    this.name = "YourComputerDeclined";
  }
}

interface Pending {
  threadId: string;
  generation: string;
  messageId: string;
  botId?: string;
  store: Store;
  resolve: (answer: ComputerAnswer, why?: string) => void;
}

const pending = new Map<string, Pending>();

/** The cleaned call a computer-control request carries in its query, or nothing. */
export function yourComputerCallFrom(query: URLSearchParams): YourComputerCall | undefined {
  const app = cleanAppName(query.get("app"));
  const site = cleanSiteName(query.get("site"));
  return app || site ? { ...(app ? { app } : {}), ...(site ? { site } : {}) } : undefined;
}

function settle(entry: Pending, answer: ComputerAnswer, source: "user" | "system"): void {
  const card = entry.store.messagesFor(entry.threadId).find((message) => message.id === entry.messageId)?.card;
  if (card && !card.answered) {
    entry.store.patchMessage(entry.threadId, entry.messageId, { card: {
      ...card, answered: answer === "deny" ? "deny" : "allow", dismissed: source !== "user",
      ...(card.computer ? { computer: { ...card.computer, answer } } : {}),
    } });
  }
  const task = entry.botId ? entry.store.projectBotForTask(entry.botId, entry.threadId) : null;
  if (turnWaitedOnPerson(task)) entry.store.setTaskActivity(task.id, entry.threadId, "working");
}

type AskingBot = Pick<BotRecord, "id" | "name" | "color" | "avatarUrl" | "notifications">;
type AskingTurn = { threadId: string; generation: string };

function raiseCard(bus: YourComputerBus, bot: AskingBot | undefined, turn: AskingTurn, card: OptionCardData, resolve: Pending["resolve"]): void {
  const { store } = bus;
  const requestId = newId();
  // The card exists before the entry, so an answer or a cancellation can always settle it.
  const message = store.appendMessage(turn.threadId, {
    role: "bot", kind: "options",
    card: { ...card, requestId, requestType: "permission", tool: YOUR_COMPUTER_TOOL },
  });
  pending.set(requestId, { threadId: turn.threadId, generation: turn.generation, messageId: message.id, botId: bot?.id, store, resolve });
  if (!bot) return;
  if (store.projectBotForTask(bot.id, turn.threadId)?.busy) store.setTaskActivity(bot.id, turn.threadId, "waiting-on-you");
  bus.notify?.(buildNotification("approval", bot, turn.threadId, card.title, { avatarUrl: bot.avatarUrl }));
}

/** Asked at every approval level, Full access too. A request that ends before the answer counts as a no. */
export function askToUseComputer(bus: YourComputerBus, bot: AskingBot, turn: AskingTurn, computer: ComputerQuestion): Promise<ComputerAnswer> {
  const { title, subtitle } = computerQuestionText(bot.name, computer.name);
  return new Promise((resolve) => raiseCard(bus, bot, turn, { title, subtitle, options: ["Allow for this chat", "Deny"], computer }, resolve));
}

/** Resolves when the person allows; rejects with YourComputerDeclined when they deny or the request ends first. */
export function askToUseYourComputer(bus: YourComputerBus, bot: AskingBot | undefined, owner: AskingTurn, call?: YourComputerCall): Promise<void> {
  const { key, params } = yourComputerQuestion(call);
  return new Promise<void>((resolve, reject) => raiseCard(bus, bot, owner, {
    title: yourComputerText(key, params),
    subtitle: yourComputerText("approval.yourComputer.detail", { name: bot?.name ?? "The bot" }),
    options: ["Allow once", "Deny"],
    yourComputer: { ...call },
  }, (answer, why) => (answer === "deny" ? reject(new YourComputerDeclined(why ?? YOUR_COMPUTER_DECLINED)) : resolve())));
}

/** True when it settled one of these asks; call before handing an answer to the engine. */
export function resolveYourComputerAsk(requestId: string, behavior: string | undefined, always = false): boolean {
  const entry = pending.get(requestId);
  if (!entry) return false;
  pending.delete(requestId);
  const answer = behavior !== "allow" ? "deny" : always ? "always" : "chat";
  settle(entry, answer, "user");
  entry.resolve(answer);
  return true;
}

/** Closes what a request left open: every ask in the thread, or only its own generation's. */
export function cancelYourComputerAsks(threadId: string, generation?: string): void {
  for (const [requestId, entry] of pending) {
    if (entry.threadId !== threadId || (generation !== undefined && entry.generation !== generation)) continue;
    pending.delete(requestId);
    settle(entry, "deny", "system");
    entry.resolve("deny", YOUR_COMPUTER_ENDED);
  }
}

/** What the screen call is told while the person has not answered this generation's ask. */
export function yourComputerWaiting(threadId: string, generation: string): string | undefined {
  for (const entry of pending.values()) if (entry.threadId === threadId && entry.generation === generation) return YOUR_COMPUTER_WAITING;
  return undefined;
}

/** Asks live in memory only: a card a previous run left open can never be answered, so it is closed at startup. */
export function dismissStaleYourComputerCards(store: Store): number {
  let dismissed = 0;
  for (const { threadId, messageId } of optionCardsForTools([YOUR_COMPUTER_TOOL])) {
    const card = store.messagesFor(threadId).find((message) => message.id === messageId)?.card;
    if (!card?.requestId || card.answered || card.dismissed || pending.has(card.requestId)) continue;
    if (store.patchMessage(threadId, messageId, { card: { ...card, answered: "deny", dismissed: true } })) dismissed += 1;
  }
  return dismissed;
}

/**
 * Asks before waiting for this computer, and once more after the wait if the turn dropped below Full access while
 * it waited, so a thread switched to Ask mid-wait never gets the screen without a card. In that rare case the host
 * stays held while the person answers; a Deny fails the claim and no screen call runs.
 */
export async function claimWithYourComputerConsent(askNow: () => boolean, ask: () => Promise<void>, bind: () => Promise<void>): Promise<void> {
  const askedFirst = askNow();
  if (askedFirst) await ask();
  await bind();
  if (!askedFirst && askNow()) await ask();
}
