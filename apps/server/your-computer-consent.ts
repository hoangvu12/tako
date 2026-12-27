import { newId } from "./contracts.ts";
import { optionCardsForTools } from "./message-db.ts";
import { buildNotification, type Notification } from "./notify.ts";
import type { BotRecord, Store } from "./store.ts";
import { turnWaitedOnPerson } from "./waiting-on-person.ts";
import type { ComputerAnswer, ComputerMay, ComputerQuestion } from "../../packages/shared/computer-use.ts";
import { computerQuestionText, YOUR_COMPUTER_TOOL } from "../../packages/shared/your-computer.ts";

export interface YourComputerBus {
  store: Store;
  notify?: (notification: Notification | null) => void;
}

interface Pending {
  threadId: string;
  generation: string;
  messageId: string;
  botId: string;
  deviceId: string;
  store: Store;
  resolve: (answer: ComputerAnswer) => void;
}

const pending = new Map<string, Pending>();

function settle(entry: Pending, answer: ComputerAnswer, source: "user" | "setting" | "turn-over"): void {
  const card = entry.store.messagesFor(entry.threadId).find((message) => message.id === entry.messageId)?.card;
  if (card && !card.answered) {
    entry.store.patchMessage(entry.threadId, entry.messageId, { card: {
      ...card, answered: answer === "deny" ? "deny" : "allow", dismissed: source !== "user",
      ...(source === "turn-over" ? { expired: true } : {}),
      ...(card.computer ? { computer: { ...card.computer, answer, ...(source === "setting" && answer === "deny" ? { setToNever: true as const } : {}) } } : {}),
    } });
  }
  const task = entry.store.projectBotForTask(entry.botId, entry.threadId);
  if (turnWaitedOnPerson(task)) entry.store.setTaskActivity(task.id, entry.threadId, "working");
}

type AskingBot = Pick<BotRecord, "id" | "name" | "color" | "avatarUrl" | "notifications">;
type AskingTurn = { threadId: string; generation: string };

export function askToUseComputer({ store, notify }: YourComputerBus, bot: AskingBot, { threadId, generation }: AskingTurn, computer: ComputerQuestion): Promise<ComputerAnswer> {
  const requestId = newId();
  const { title, subtitle } = computerQuestionText(bot.name, computer.name);
  const message = store.appendMessage(threadId, {
    role: "bot", kind: "options",
    card: { title, subtitle, options: ["Allow for this chat", "Deny"], computer, requestId, requestType: "permission", tool: YOUR_COMPUTER_TOOL },
  });
  const answer = new Promise<ComputerAnswer>((resolve) => pending.set(requestId, { threadId, generation, messageId: message.id, botId: bot.id, deviceId: computer.deviceId, store, resolve }));
  if (store.projectBotForTask(bot.id, threadId)?.busy) store.setTaskActivity(bot.id, threadId, "waiting-on-you");
  notify?.(buildNotification("approval", bot, threadId, title, { avatarUrl: bot.avatarUrl }));
  return answer;
}

export function resolveYourComputerAsk(requestId: string, behavior: string | undefined, always = false): boolean {
  const entry = pending.get(requestId);
  if (!entry) return false;
  pending.delete(requestId);
  const answer = behavior !== "allow" ? "deny" : always ? "always" : "chat";
  settle(entry, answer, "user");
  entry.resolve(answer);
  return true;
}

export function settleYourComputerAsksFor(deviceId: string, may: ComputerMay): void {
  if (may === "ask") return;
  const answer = may === "always" ? "always" : "deny";
  for (const [requestId, entry] of pending) {
    if (entry.deviceId !== deviceId) continue;
    pending.delete(requestId);
    settle(entry, answer, "setting");
    entry.resolve(answer === "always" ? "chat" : answer);
  }
}

export function cancelYourComputerAsks(threadId: string, generation?: string): void {
  for (const [requestId, entry] of pending) {
    if (entry.threadId !== threadId || (generation !== undefined && entry.generation !== generation)) continue;
    pending.delete(requestId);
    settle(entry, "deny", "turn-over");
    entry.resolve("deny");
  }
}

export function dismissStaleYourComputerCards(store: Store): number {
  let dismissed = 0;
  for (const { threadId, messageId } of optionCardsForTools([YOUR_COMPUTER_TOOL])) {
    const card = store.messagesFor(threadId).find((message) => message.id === messageId)?.card;
    if (!card?.requestId || card.answered || card.dismissed || pending.has(card.requestId)) continue;
    if (store.patchMessage(threadId, messageId, { card: { ...card, answered: "deny", dismissed: true, expired: true } })) dismissed += 1;
  }
  return dismissed;
}
