import { randomBytes } from "node:crypto";
import { parseChatCommand } from "../../../packages/shared/chat-commands.ts";
import { failedTurnCause, isErrorDump } from "../../../packages/shared/failed-turn.ts";
import { emailProblemText } from "../../../packages/shared/email-review.ts";
import { liveCardKind } from "../../../packages/shared/live-approval.ts";
import { MESSENGER_LABELS, MESSENGER_PLATFORMS, isMessengerPlatform, type MessengerPlatform } from "../../../packages/shared/messengers.ts";
import { requestNeedsInput } from "../guarded-requests.ts";
import { needsInputQuestion } from "../runtime-coordinator.ts";
import { placeLinksAsWords } from "../app-places.ts";
import { conversationLanguage } from "../server-lines.ts";
import { isStopCommand } from "../stop-command.ts";
import type { Message } from "../store.ts";
import { cardChoices, cardText, questionText, type CardChoice } from "./cards.ts";
import { GroupContext, withGroupContext, withQuoted } from "./group-context.ts";
import type { MessengerLink } from "./secrets.ts";
import type { MessengerState } from "./state.ts";
import { splitMessage } from "./text.ts";

export interface MessengerPerson { id: string; name: string }
export interface InboundFile { name: string; mime?: string; size?: number; fetch(): Promise<{ bytes: Buffer; mime: string }> }
export interface InboundMessage {
  platform: MessengerPlatform;
  botId: string;
  chatId: string;
  chatKind: "dm" | "group";
  chatTitle?: string;
  messageId: string;
  sender: MessengerPerson;
  text: string;
  files: InboundFile[];
  /** A direct message, or a group message that mentions the bot, replies to it or is a command for it. */
  addressed: boolean;
  /** The message this one replies to, as the chat app delivered it: `own` when the bot sent it. */
  quoted?: { name: string; own: boolean; text: string };
}
export interface OutboundFile { bytes: Buffer; mime: string; name: string; kind: "image" | "file" | "audio" }
/** A tap on one of a card's buttons: Telegram's callback query, or Discord's interaction (its id and token). */
export interface ChoiceAck { id: string; token?: string; appId?: string }
/** An emoji someone put on a message in a chat the bot is in. */
export interface InboundReaction { platform: MessengerPlatform; botId: string; chatId: string; senderId: string; messageId: string; emoji: string }
export interface InboundChoice { platform: MessengerPlatform; botId: string; chatId: string; senderId: string; data: string; sentId?: string; ack: ChoiceAck }
export interface MessengerTransport {
  maxText: number;
  sendText(botId: string, chatId: string, text: string, options?: { replyTo?: string; plain?: boolean }): Promise<void>;
  /** A message with one button per choice; resolves to the sent message's id. */
  sendChoices(botId: string, chatId: string, text: string, buttons: Array<{ label: string; data: string }>): Promise<string | null>;
  /** Takes the buttons off a sent card and says what happened; with `ack`, also answers the tap (a short toast on Telegram). */
  settleChoices(botId: string, chatId: string, sentId: string | undefined, note: string, ack?: ChoiceAck & { toast?: string }): Promise<void>;
  sendFile(botId: string, chatId: string, file: OutboundFile): Promise<void>;
  typing(botId: string, chatId: string): Promise<void>;
  react(botId: string, chatId: string, messageId: string, emoji: string): Promise<void>;
  refusedForGood(error: unknown): boolean;
  typingEveryMs: number;
}

export interface MessengerBridgeDeps {
  state: MessengerState;
  transport(platform: MessengerPlatform): MessengerTransport;
  link(botId: string, platform: MessengerPlatform): MessengerLink | null;
  /** The pairing code was right: this person owns the bot's chat-app account from now on. */
  claim(botId: string, platform: MessengerPlatform, owner: MessengerPerson): void;
  /** A wrong pairing code; the code is dropped after too many. */
  pairMiss(botId: string, platform: MessengerPlatform): void;
  ownerChat(botId: string, platform: MessengerPlatform): Promise<string>;
  bot(botId: string): { id: string; name: string } | null;
  botOf(threadId: string): string | undefined;
  mainThread(botId: string): string | null;
  findGroupThread(botId: string, platform: MessengerPlatform, chatId: string): string | null;
  openGroupThread(botId: string, platform: MessengerPlatform, chatId: string, title: string): string | null;
  groupOf(threadId: string): { app: MessengerPlatform; chatId: string } | undefined;
  busy(threadId: string): boolean;
  clear(botId: string, threadId: string): "cleared" | "busy" | "missing";
  send(input: { botId: string; threadId: string; text: string; words?: string; sendId: string; from?: string; platform: MessengerPlatform }): Promise<void>;
  messages(threadId: string): readonly Message[];
  mark(threadId: string, messageId: string, patch: Pick<Message, "via" | "notSent">): void;
  answerCard(threadId: string, requestId: string, reply: CardChoice["reply"], platform: MessengerPlatform, emailRevision?: number): Promise<{ ok: true } | { ok: false; error: string }>;
  onChange(listener: (change: { type: string; threadId?: string }) => void): () => void;
  saveAttachment(bytes: Buffer, name: string, mime: string): Promise<{ path: string; kind: "image" | "file"; name: string } | null>;
  readAttachment(path: string): { bytes: Buffer; mime: string; name: string } | null;
  now?: () => number;
  log?: (line: string) => void;
  retryAfterMs?: readonly number[];
}

const START_FAILED = "I couldn't start on that. Check the Tako app for details.";
const TURN_FAILED = "I couldn't finish that. Check the Tako app for details.";
const NEEDS_INPUT = "I need you in the Tako app to continue: an approval or a question is waiting there.";
const SHOWN_IN_APP = "There is something for you to look at in Tako.";
const GROUP_NEEDS_INPUT = "I can't go on with that here: my owner has to look at something in Tako first.";
const TELL_AGAIN_MS = 6 * 60 * 60_000;
const RESET_CONFIRM_MS = 2 * 60_000;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const RETRY_AFTER_MS = [2_000, 10_000, 30_000, 120_000];
const THANKS = /^(?:thanks?|thank (?:you|u)|thx|ty|tysm|thanks (?:a lot|so much)|many thanks|cheers)(?: (?:so much|a lot|again|mate|man))?[\s!.]*(?:🙏|❤️|👍)?[\s!.]*$/iu;
const YES_REACTIONS = new Set(["👍", "❤", "❤️", "✅", "👌"]);
const YES_CHOICE = /^\s*(?:yes|yep|yeah|sure|ok|okay|go ahead|do it|confirm|approve)\b/i;
const LISTEN_ON = "From now on, when someone mentions me here I also read what the group said since my last reply (up to 30 messages from the last day). Telegram shows me those only while my privacy mode is off: in @BotFather send /setprivacy, pick me, then Disable. /unlisten stops it.";
const LISTEN_DISCORD = "On Discord I only see messages that mention me or reply to me, so I can't read the rest of this channel.";
const LISTEN_OFF = "I no longer read this group's messages that aren't for me.";

/** Security: words from a chat app never carry the app's own attachment markup, which would point the bot at a file. */
function defuse(text: string): string {
  return text.replace(/<(?=\s*\/?\s*(?:attached-(?:file|image)|pasted-text)\b)/gi, "&lt;");
}
function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll("\t", "&#9;").replaceAll("\r", "&#13;").replaceAll("\n", "&#10;");
}

const sendIdOf = (message: InboundMessage): string => `${message.platform}:${message.chatId}:${message.messageId}`;
const messageIdIn = (sendId: string | undefined): string | undefined => sendId?.split(":")[2];
const groupKey = (platform: MessengerPlatform, botId: string, chatId: string): string => `${platform}:${botId}:${chatId}`;

const fromPerson = (line: Message): boolean => line.role === "user" && line.kind === "text" && !line.peerAsk && !line.aside && !line.routineStart && line.via !== "api";

const letIn = (link: MessengerLink, chatId: string): boolean => link.allowed.some((one) => one.kind === "chat" && one.id === chatId);

export function lastWroteFrom(messages: readonly Message[]): MessengerPlatform | undefined {
  const via = messages.findLast(fromPerson)?.via;
  return isMessengerPlatform(via) ? via : undefined;
}

type Owed = "card" | "text" | "failed";
const isShownInApp = (row: Message): boolean => row.kind === "widget" || row.kind === "ui" || row.kind === "app";
const failure = (row: Message): boolean => row.kind === "activity" && Boolean(row.tool && failedTurnCause(row.tool.name) !== null && !row.tool.partial && !row.tool.limitHold);
function owedAs(row: Message): Owed | null {
  if (row.role !== "bot" || row.via || row.notSent || row.setupSuggestion) return null;
  if (cardChoices(row.card) || liveCardKind(row.card) === "question" || requestNeedsInput(row)) return "card";
  if (isShownInApp(row) || (row.kind === "text" && !row.handoff && !row.forModel && !row.autoSummary && !row.sideReply && (row.text?.trim() || row.attachments?.length))) return "text";
  return failure(row) ? "failed" : null;
}

export function createMessengerBridge(deps: MessengerBridgeDeps) {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => {});
  const retryAfterMs = deps.retryAfterMs ?? RETRY_AFTER_MS;
  const { state } = deps;
  const seen = new Set<string>();
  const resetAsked = new Map<string, number>();
  const told = new Map<string, number>();
  const inbound = new Map<string, Promise<void>>();
  const lanes = new Map<string, Promise<void>>();
  const settledFrom = new Map<string, string>();
  const typing = new Map<string, ReturnType<typeof setTimeout>>();
  const groupContext = new GroupContext();
  const waits = new Set<() => void>();
  let stopped = false;

  const pause = (ms: number) => new Promise<void>((resolve) => {
    const done = () => { clearTimeout(timer); waits.delete(done); resolve(); };
    const timer = setTimeout(done, ms);
    waits.add(done);
  });

  async function say(platform: MessengerPlatform, botId: string, chatId: string, text: string, replyTo?: string): Promise<void> {
    try { await deps.transport(platform).sendText(botId, chatId, text, { replyTo }); } catch { log(`${MESSENGER_LABELS[platform]} message could not be sent.`); }
  }

  async function sendWithRetries(platform: MessengerPlatform, send: () => Promise<unknown>): Promise<boolean> {
    for (let attempt = 0; ; attempt++) {
      try { await send(); return true; }
      catch (error) {
        if (stopped || attempt >= retryAfterMs.length || deps.transport(platform).refusedForGood(error)) return false;
        await pause(retryAfterMs[attempt]!);
        if (stopped) return false;
      }
    }
  }

  interface OwedRow { threadId: string; botId: string; row: Message; as: Owed; line: Message; platform: MessengerPlatform }

  function failureStands(threadId: string, since: readonly Message[]): boolean {
    const next = since.findIndex(fromPerson);
    return !deps.busy(threadId) && !since.slice(0, next < 0 ? undefined : next).some((row) => row.role === "bot" && row.kind === "text");
  }

  function nextOwed(threadId: string): OwedRow | null {
    const botId = deps.botOf(threadId);
    if (!botId || !MESSENGER_PLATFORMS.some((platform) => deps.link(botId, platform))) return null;
    const all = deps.messages(threadId), settled = settledFrom.get(threadId);
    const messages = all.slice(Math.max(0, settled ? all.findIndex((one) => one.id === settled) : 0));
    let line: Message | undefined, waiting = false;
    for (const [index, row] of messages.entries()) {
      if (fromPerson(row)) { line = row; continue; }
      const platform = line?.via, as = owedAs(row);
      if (!line || !as || !isMessengerPlatform(platform)) continue;
      const link = deps.link(botId, platform);
      if (!link || row.at < link.connectedAt) continue;
      if (as === "failed" && !failureStands(threadId, messages.slice(index + 1))) { waiting = true; continue; }
      const becomesCardAtTurnEnd = row.kind === "text" && needsInputQuestion(row.text ?? "") !== undefined && deps.busy(threadId);
      if (becomesCardAtTurnEnd) return null;
      return { threadId, botId, row, as, line, platform };
    }
    if (line && !waiting) settledFrom.set(threadId, line.id);
    return null;
  }

  async function chatOf(threadId: string, botId: string, platform: MessengerPlatform): Promise<string | null> {
    const link = deps.link(botId, platform), group = deps.groupOf(threadId);
    if (group) return link && letIn(link, group.chatId) ? group.chatId : null;
    return link?.owner ? deps.ownerChat(botId, platform) : null;
  }

  async function sendWords({ threadId, botId, line, platform }: OwedRow, chatId: string, words: string, plain = false): Promise<boolean> {
    const transport = deps.transport(platform), replyTo = deps.groupOf(threadId) ? messageIdIn(line.sendId) : undefined;
    for (const [index, piece] of splitMessage(words, transport.maxText).entries()) {
      if (!await sendWithRetries(platform, () => transport.sendText(botId, chatId, piece, { plain, ...(index === 0 ? { replyTo } : {}) }))) return false;
    }
    return true;
  }

  async function sendFiles(owed: OwedRow, chatId: string): Promise<void> {
    for (const attachment of owed.row.attachments ?? []) {
      const file = deps.readAttachment(attachment.path), name = ("name" in attachment && attachment.name) || file?.name || "a file";
      const took = file && await sendWithRetries(owed.platform, () => deps.transport(owed.platform).sendFile(owed.botId, chatId, { bytes: file.bytes, mime: attachment.mime || file.mime, name, kind: attachment.kind }));
      if (!took && !stopped) await sendWords(owed, chatId, `I couldn't send ${name} here. It's in Tako.`);
    }
  }

  async function offer(owed: OwedRow, chatId: string): Promise<boolean> {
    const { threadId, botId, row, platform } = owed, card = row.card!, choices = cardChoices(card)!, transport = deps.transport(platform);
    const problem = card.emailProblem ? `${emailProblemText(card.emailProblem)}\n\n` : "";
    const id = randomBytes(8).toString("base64url"), pieces = splitMessage(`${problem}${cardText(card)}`, transport.maxText);
    for (const piece of pieces.slice(0, -1)) if (!await sendWithRetries(platform, () => transport.sendText(botId, chatId, piece, { plain: true }))) return false;
    let sentId: string | null = null;
    const took = await sendWithRetries(platform, async () => {
      sentId = await transport.sendChoices(botId, chatId, pieces.at(-1)!, choices.map((choice, index) => ({ label: choice.label, data: `dk:${id}:${index}` })));
    });
    if (!took) return !stopped && sendWords(owed, chatId, NEEDS_INPUT);
    state.addOffer({ id, botId, platform, chatId, threadId, requestId: card.requestId!, cardMessageId: row.id, labels: choices.map((choice) => choice.label), at: now(),
      ...(sentId ? { sentId } : {}), ...(card.revision !== undefined ? { revision: card.revision } : {}) });
    return true;
  }

  async function sendRow(owed: OwedRow, chatId: string): Promise<boolean> {
    const { row, as, threadId, botId } = owed;
    if (as === "failed") return sendWords(owed, chatId, TURN_FAILED);
    if (as === "card") {
      if (deps.groupOf(threadId)) return sendWords(owed, chatId, GROUP_NEEDS_INPUT);
      if (cardChoices(row.card)) return offer(owed, chatId);
      return liveCardKind(row.card) === "question" ? sendWords(owed, chatId, questionText(row.card!), true) : sendWords(owed, chatId, NEEDS_INPUT);
    }
    const words = placeLinksAsWords(row.text ?? "", { language: conversationLanguage(threadId), botName: deps.bot(botId)?.name ?? "" }).trim() || (isShownInApp(row) ? SHOWN_IN_APP : "");
    if (words && !await sendWords(owed, chatId, isErrorDump(words) ? TURN_FAILED : words)) return false;
    await sendFiles(owed, chatId);
    return true;
  }

  async function deliver(owed: OwedRow): Promise<void> {
    let chatId: string | null = null;
    await sendWithRetries(owed.platform, async () => { chatId = await chatOf(owed.threadId, owed.botId, owed.platform); });
    const took = chatId !== null && !stopped && await sendRow(owed, chatId);
    if (stopped && !took) return;
    if (!took) log(`A ${MESSENGER_LABELS[owed.platform]} reply was given up on.`);
    deps.mark(owed.threadId, owed.row.id, took ? { via: owed.platform } : { notSent: owed.platform });
  }

  function inLane(threadId: string, work: () => Promise<void>): void {
    const next = (lanes.get(threadId) ?? Promise.resolve()).then(work).catch(() => log("A chat app reply could not be completed."));
    lanes.set(threadId, next);
    void next.then(() => { if (lanes.get(threadId) === next) lanes.delete(threadId); });
  }

  function evaluate(threadId: string): void {
    if (stopped) return;
    settleStale(threadId);
    keepTyping(threadId);
    if (!nextOwed(threadId)) return;
    inLane(threadId, async () => {
      for (let owed = nextOwed(threadId); owed && !stopped; owed = nextOwed(threadId)) await deliver(owed);
    });
  }
  const unsubscribe = deps.onChange((change) => { if (change.threadId) evaluate(change.threadId); });

  function keepTyping(threadId: string): void {
    const botId = deps.botOf(threadId);
    if (typing.has(threadId) || !botId || !deps.busy(threadId)) return;
    const platform = lastWroteFrom(deps.messages(threadId));
    if (!platform || !deps.link(botId, platform)) return;
    const transport = deps.transport(platform);
    const tick = () => {
      if (!deps.busy(threadId)) { typing.delete(threadId); evaluate(threadId); return; }
      typing.set(threadId, setTimeout(tick, transport.typingEveryMs));
      if (lastWroteFrom(deps.messages(threadId)) !== platform) return;
      void chatOf(threadId, botId, platform).then((chatId) => chatId === null ? undefined : transport.typing(botId, chatId)).catch(() => {});
    };
    tick();
  }

  function settleStale(threadId: string): void {
    const newest = new Map(state.offers().filter((one) => one.threadId === threadId).map((one) => [one.cardMessageId, one]));
    for (const one of newest.values()) {
      const row = deps.messages(threadId).find((m) => m.id === one.cardMessageId), card = row?.card, open = cardChoices(card) !== null;
      if (open ? card!.revision === one.revision : one.settled) continue;
      state.settleOffer(one.id, card?.revision);
      const words = open ? "This email changed. Here is how it reads now:" : card?.answered ? `Answered in Tako: ${card.answeredText ?? card.answered}.` : "This is no longer waiting.";
      inLane(threadId, async () => {
        if (!one.settled) await deps.transport(one.platform).settleChoices(one.botId, one.chatId, one.sentId, words).catch(() => {});
        if (open) await offer({ threadId, botId: one.botId, row: row!, as: "card", line: row!, platform: one.platform }, one.chatId);
      });
    }
  }

  async function choose(choice: InboundChoice, tap = true): Promise<void> {
    const transport = deps.transport(choice.platform);
    const [, id, index] = /^dk:([\w-]{6,20}):(\d{1,2})$/.exec(choice.data) ?? [];
    const one = state.offers().find((offer) => offer.id === id);
    const ack = (toast: string) => tap ? transport.settleChoices(choice.botId, choice.chatId, undefined, "", { ...choice.ack, toast }).catch(() => {}) : undefined;
    if (!one || one.botId !== choice.botId || one.platform !== choice.platform || one.chatId !== choice.chatId) { await ack("That choice is no longer open."); return; }
    const link = deps.link(choice.botId, choice.platform);
    if (!link?.owner || link.owner.id !== choice.senderId) { await ack("Only the bot's owner can answer this."); return; }
    const card = deps.messages(one.threadId).find((m) => m.id === one.cardMessageId)?.card;
    const picked = cardChoices(card)?.[Number(index)];
    if (one.settled || !card || !picked || picked.label !== one.labels[Number(index)]) {
      state.settleOffer(one.id);
      if (tap) await transport.settleChoices(choice.botId, choice.chatId, one.sentId ?? choice.sentId, "This was already answered.", { ...choice.ack, toast: "Already answered." }).catch(() => {});
      return;
    }
    state.settleOffer(one.id);
    let result: Awaited<ReturnType<MessengerBridgeDeps["answerCard"]>>;
    try { result = await deps.answerCard(one.threadId, one.requestId, picked.reply, one.platform, one.revision); }
    catch { result = { ok: false, error: "It could not be answered." }; }
    const text = splitMessage(cardText(card), transport.maxText).at(-1)!;
    await transport.settleChoices(choice.botId, choice.chatId, one.sentId ?? choice.sentId,
      `${text}\n\n${result.ok ? `You chose: ${picked.label}` : result.error}`, tap ? { ...choice.ack, toast: result.ok ? picked.label : result.error } : undefined).catch(() => {});
  }

  /** Security: a 👍 answers only a question card with exactly one yes-like choice among at most three, never an approval,
   * a review or a send to others, and only from the owner (choose checks that). */
  async function reacted(reaction: InboundReaction): Promise<void> {
    if (!YES_REACTIONS.has(reaction.emoji)) return;
    const one = state.offers().find((offer) => !offer.settled && offer.sentId === reaction.messageId && offer.platform === reaction.platform
      && offer.botId === reaction.botId && offer.chatId === reaction.chatId);
    const card = one && deps.messages(one.threadId).find((m) => m.id === one.cardMessageId)?.card;
    if (!one || !card || liveCardKind(card) !== "question" || card.outboundRequest) return;
    const choices = cardChoices(card) ?? [];
    const yes = choices.flatMap((choice, index) => YES_CHOICE.test(choice.label) ? [index] : []);
    if (yes.length !== 1 || choices.length > 3) return;
    await choose({ platform: reaction.platform, botId: reaction.botId, chatId: reaction.chatId, senderId: reaction.senderId, data: `dk:${one.id}:${yes[0]}`, ack: { id: "" } }, false);
  }

  async function files(message: InboundMessage): Promise<string[]> {
    const notes: string[] = [], tags: string[] = [];
    for (const file of message.files.slice(0, 10)) {
      const name = defuse(file.name.replace(/[\r\n]+/g, " ").slice(0, 200)) || "file";
      if (file.size !== undefined && file.size > MAX_FILE_BYTES) { notes.push(`(${name} was too large to bring over, over 20 MB)`); continue; }
      try {
        const downloaded = await file.fetch();
        const saved = await deps.saveAttachment(downloaded.bytes, name, file.mime || downloaded.mime);
        if (!saved) notes.push(`(${name} is a file type the bot can't open)`);
        else tags.push(`<attached-${saved.kind} path="${escapeAttribute(saved.path)}" name="${escapeAttribute(saved.name)}" />`);
      } catch { notes.push(`(${name} could not be downloaded)`); }
    }
    return [notes.join("\n"), tags.join("\n")].filter(Boolean);
  }

  async function turnAway(platform: MessengerPlatform, botId: string, chatId: string, words: string): Promise<void> {
    const key = groupKey(platform, botId, chatId), last = told.get(key);
    if (last !== undefined && now() - last < TELL_AGAIN_MS) return;
    told.set(key, now());
    if (told.size > 2000) told.delete(told.keys().next().value!);
    await say(platform, botId, chatId, words);
  }

  async function holdGroupForOwner(platform: MessengerPlatform, botId: string, chatId: string, title: string): Promise<void> {
    state.knock({ botId, platform, id: chatId, kind: "chat", name: title, at: now() });
    await turnAway(platform, botId, chatId, `${deps.bot(botId)?.name ?? "This bot"} only answers here once its owner lets this group in from Tako.`);
  }

  function pairCodeIn(text: string): string | null {
    const match = /^\s*(?:\/start(?:@\w+)?\s+)?([A-Za-z0-9]{6,32})\s*$/.exec(text);
    return match ? match[1]!.toUpperCase() : null;
  }

  async function answeredPairing(message: InboundMessage, link: MessengerLink, botName: string): Promise<boolean> {
    const { platform, botId, chatId, text } = message;
    if (!link.pairCode || link.owner) return false;
    const code = pairCodeIn(text);
    if (code === link.pairCode.toUpperCase()) {
      deps.claim(botId, platform, message.sender);
      await say(platform, botId, chatId, `Connected. This is the same chat with ${botName} as in Tako, and only you can write to it here. Add ${botName} to a group to talk to it there with others.`);
      return true;
    }
    if (!code && !/^\s*\/start\b/.test(text)) return false;
    deps.pairMiss(botId, platform);
    await say(platform, botId, chatId, code
      ? `That code doesn't match ${botName}'s. Ask ${botName} in Tako for its ${MESSENGER_LABELS[platform]} link and open it again.`
      : `${botName} isn't claimed yet. Open the link ${botName} gave you in Tako, or send its pairing code here.`);
    return true;
  }

  async function reset(message: InboundMessage, threadId: string | null, botName: string): Promise<void> {
    const { platform, botId, chatId } = message, key = groupKey(platform, botId, chatId), answer = (words: string) => say(platform, botId, chatId, words);
    if (!threadId) return answer("There's nothing to reset yet.");
    const asked = resetAsked.get(key);
    if (asked === undefined || now() - asked > RESET_CONFIRM_MS) {
      resetAsked.set(key, now());
      const which = message.chatKind === "dm" ? "This is the same chat as in the Tako app, so it starts over there too." : "This starts this group's conversation over.";
      return answer(`Reset? ${which} ${botName} stops seeing the earlier messages; its memory, files, routines and settings stay. Send ${message.text.trim()} again to reset.`);
    }
    const outcome = deps.clear(botId, threadId);
    if (outcome !== "busy") resetAsked.delete(key);
    return answer(outcome === "cleared" ? "Done: this conversation starts over."
      : outcome === "busy" ? "I'm in the middle of a reply. Send it again once it's done." : "I couldn't reset this conversation. Check the Tako app for details.");
  }

  async function handle(message: InboundMessage): Promise<void> {
    const { platform, botId, chatId } = message, group = message.chatKind === "group";
    const link = deps.link(botId, platform), sendId = sendIdOf(message);
    if (stopped || !link || seen.has(`${botId}:${sendId}`)) return;
    seen.add(`${botId}:${sendId}`);
    if (seen.size > 4000) seen.delete(seen.values().next().value!);
    const botName = deps.bot(botId)?.name ?? "this bot", text = message.text.trim(), key = groupKey(platform, botId, chatId);
    const owner = link.owner?.id === message.sender.id;

    if (group && !message.addressed) {
      if (text && letIn(link, chatId) && state.listens(key)) groupContext.add(key, { name: message.sender.name, text: defuse(text), at: now() });
      return;
    }
    if (group && !letIn(link, chatId)) return holdGroupForOwner(platform, botId, chatId, message.chatTitle || chatId);
    if (!group && !owner) {
      if (!await answeredPairing(message, link, botName)) await turnAway(platform, botId, chatId, `${botName} is private: only its owner can write to it here.`);
      return;
    }

    const existing = group ? deps.findGroupThread(botId, platform, chatId) : deps.mainThread(botId);
    const command = message.files.length ? undefined : /^\/(\w+)(?:@\w+)?\s*$/.exec(text)?.[1]?.toLowerCase();
    const resets = command !== undefined && parseChatCommand(text) !== null, listens = group && (command === "listen" || command === "unlisten");
    if ((resets || listens) && !owner) return say(platform, botId, chatId, "Only the bot's owner can do that.", message.messageId);
    if (resets) return reset(message, existing, botName);
    if (listens) {
      const on = command === "listen" && platform === "telegram";
      state.setListening(key, on);
      if (!on) groupContext.drop(key);
      return say(platform, botId, chatId, command === "unlisten" ? LISTEN_OFF : on ? LISTEN_ON : LISTEN_DISCORD, message.messageId);
    }
    if (command === "start") return say(platform, botId, chatId, group ? `Hi, this is ${botName}. Mention me or reply to me to talk to me here.` : `Hi, this is ${botName}, the same chat as in Tako. Send /reset to start it over.`);
    if (THANKS.test(text) && !message.files.length && existing && !deps.busy(existing) && deps.messages(existing).at(-1)?.role === "bot") {
      try { return await deps.transport(platform).react(botId, chatId, message.messageId, "👍"); } catch {}
    }

    const stops = !message.files.length && isStopCommand(text, botName);
    const said = stops ? defuse(text) : withQuoted(message.quoted && { ...message.quoted, text: defuse(message.quoted.text) }, [defuse(text), ...await files(message)].filter(Boolean).join("\n\n"));
    const body = said && !stops && group && state.listens(key) ? withGroupContext(groupContext.take(key, now()), said) : said;
    if (!body || stopped || deps.link(botId, platform)?.account.id !== link.account.id) return;
    const threadId = existing ?? (group ? deps.openGroupThread(botId, platform, chatId, message.chatTitle || "Group") : null);
    if (!threadId) { log(`${MESSENGER_LABELS[platform]} message has no conversation to go to.`); return; }
    if (deps.messages(threadId).some((m) => m.role === "user" && m.sendId === sendId)) return;
    try {
      await deps.send({ botId, threadId, text: body, sendId, platform, ...(group ? { from: message.sender.name } : message.files.length ? {} : { words: defuse(text) }) });
    } catch (error) {
      const { code, message: reason } = error as Error & { code?: unknown };
      await say(platform, botId, chatId, code === "guest_engine" || code === "unfit_answer" ? reason : START_FAILED, group ? message.messageId : undefined);
      log(`${MESSENGER_LABELS[platform]} request could not be started.`);
      return;
    }
    if (group) void deps.transport(platform).react(botId, chatId, message.messageId, "👀").catch(() => {});
    evaluate(threadId);
  }

  return {
    /** Messages from one bot's account are handled one at a time, in order. */
    receive(message: InboundMessage): Promise<void> {
      const lane = `${message.platform}:${message.botId}`;
      const task = (inbound.get(lane) ?? Promise.resolve()).then(() => handle(message)).catch((error: unknown) => {
        seen.delete(`${message.botId}:${sendIdOf(message)}`);
        throw error;
      });
      const tail = task.catch(() => log("A chat app message could not be handled."));
      inbound.set(lane, tail);
      void tail.then(() => { if (inbound.get(lane) === tail) inbound.delete(lane); });
      return task;
    },
    /** A tap on a card's button; only the paired owner's answer reaches the card. */
    choose(choice: InboundChoice): Promise<void> {
      return choose(choice).catch(() => log("A chat app button press could not be handled."));
    },
    /** A 👍 from the owner on a yes-or-no question sent as buttons answers yes. */
    react(reaction: InboundReaction): Promise<void> {
      return reacted(reaction).catch(() => log("A chat app reaction could not be handled."));
    },
    holdGroupForOwner,
    resume(threadIds: Iterable<string>): void {
      for (const threadId of threadIds) evaluate(threadId);
    },
    forgetBot(botId: string, platform: MessengerPlatform): void {
      state.removeBot(botId, platform);
      groupContext.drop(`${platform}:${botId}:`);
    },
    forgetOwner(botId: string, platform: MessengerPlatform): void {
      state.removeOffers(botId, platform);
    },
    forgetThread(threadId: string): void {
      settledFrom.delete(threadId);
      state.removeThread(threadId);
    },
    async stop(): Promise<void> {
      stopped = true;
      unsubscribe();
      for (const timer of typing.values()) clearTimeout(timer);
      for (const done of Array.from(waits)) done();
      await Promise.all(lanes.values());
    },
  };
}
export type MessengerBridge = ReturnType<typeof createMessengerBridge>;
