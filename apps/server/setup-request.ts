import { setupRequestLine } from "./initial-greeting.ts";
import { parseSetupCommand } from "./setup-mode.ts";
import type { BotRecord, Message, Store } from "./store.ts";
import { extractTurnImages } from "./turn-images.ts";

export type SetupRequestStore = Pick<Store, "bots" | "bot" | "taskByThread" | "messagesFor" | "patchMessage" | "appendMessage" | "patchTask">;

export function blankBot(bot: Pick<BotRecord, "soul" | "description">): boolean {
  return !bot.soul?.trim() && !bot.description?.trim();
}

export function openSetupOffer(store: SetupRequestStore, botId: string, threadId: string): Message | null {
  const bot = store.bot(botId);
  if (!bot || !blankBot(bot) || !store.taskByThread(botId, threadId)) return null;
  const thread = store.messagesFor(threadId);
  const greeting = thread[0];
  if (thread.some((message) => message.role === "user")) return null;
  return greeting?.setupOffer === true && greeting.role === "bot" ? greeting : null;
}

export type SetupAsk =
  | { ok: true; message: Message }
  | { ok: true; already: true }
  | { ok: true; picked: true }
  | { ok: false; status: 404 | 409; error: string };

const HAS_INSTRUCTIONS = "This bot already has instructions. To change its job, type /setup and what you'd like it to do.";
const STARTED = "This chat has already started. Type /setup and what you'd like this bot to do.";

/** The press. A second press while the conversation waits changes nothing, so a double click says the line once.
 * `picked`: a choice on the card, whose words the caller sends next, so the bot's own line is not said. */
export function askForSetup(store: SetupRequestStore, botId: string, threadId: string, language: string | undefined, picked = false): SetupAsk {
  const bot = store.bot(botId);
  const task = bot ? store.taskByThread(botId, threadId) : null;
  if (!bot || !task) return { ok: false, status: 404, error: "There is no such conversation." };
  if (task.setupRequest) return { ok: true, already: true };
  const offer = openSetupOffer(store, botId, threadId);
  if (!offer) return { ok: false, status: 409, error: blankBot(bot) ? STARTED : HAS_INSTRUCTIONS };
  if (picked) {
    store.patchTask(botId, threadId, { setupRequest: { at: Date.now() } });
    return { ok: true, picked: true };
  }
  const message = store.appendMessage(threadId, { role: "bot", kind: "text", text: setupRequestLine(language) });
  store.patchTask(botId, threadId, { setupRequest: { at: message.at } });
  return { ok: true, message };
}

/** The x on the chip or on the card: the conversation stops waiting and the card closes, so lines run as typed. */
export function cancelSetupRequest(store: SetupRequestStore, botId: string, threadId: string): "cleared" | "unknown" {
  const task = store.bot(botId) ? store.taskByThread(botId, threadId) : null;
  if (!task) return "unknown";
  if (task.setupRequest) store.patchTask(botId, threadId, { setupRequest: undefined });
  const greeting = store.messagesFor(threadId)[0];
  if (greeting?.setupOffer) store.patchMessage(threadId, greeting.id, { setupOffer: undefined });
  return "cleared";
}

export interface SetupTurn {
  botId: string;
  threadId: string;
  /** The stored line this turn answers. */
  line: Message;
  /** The person wrote it here: not a routine, another bot, a card, a coordination or an edit. */
  person: boolean;
  /** The line an edit replaced. */
  editedFrom?: string;
  /** The bot's model can set itself up (its tools are mounted); without them the line runs as typed. */
  mounted: boolean;
}

const command = (line: Message): boolean => (line.text ?? "").trimStart().startsWith("/");

export function takeSetupRequest(store: SetupRequestStore, turn: SetupTurn): Message | null {
  const { botId, threadId, line } = turn;
  if (line.role !== "user" || line.peerAsk) return null;
  if (line.setupRequest) return turn.mounted ? line : null;
  const edited = turn.editedFrom ? store.messagesFor(threadId).find((message) => message.id === turn.editedFrom) : undefined;
  if (edited?.setupRequest) return command(line) ? null : mark(store, threadId, line, turn.mounted);
  if (!turn.person || line.relayed) return null;
  if (!store.taskByThread(botId, threadId)?.setupRequest) return null;
  store.patchTask(botId, threadId, { setupRequest: undefined });
  const bot = store.bot(botId);
  if (command(line) || !bot || !blankBot(bot)) return null;
  return mark(store, threadId, line, turn.mounted);
}

function mark(store: SetupRequestStore, threadId: string, line: Message, mounted: boolean): Message | null {
  if (!mounted) return null;
  return store.patchMessage(threadId, line.id, { setupRequest: true }) ?? { ...line, setupRequest: true };
}

export function setupCommandText(text: string): string {
  return parseSetupCommand(text) ? text : `/setup ${text}`;
}

export function setupTurnText(line: Message, nativeImages: boolean): string {
  const words = nativeImages ? extractTurnImages(line.text ?? "").text : line.text ?? "";
  return setupCommandText(words);
}
