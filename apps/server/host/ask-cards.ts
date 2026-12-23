// A bot asks the person with a card in its own conversation: one it asks with its question tool, or the one a NEEDS
// INPUT line leaves, in a job another bot gave it or in its own chat. The person answers it there, by tap or in words. At
// Full access a job's question goes to the bot that asked for it instead: its card says who decides and what was picked,
// and blocks nothing. A card whose work ended, or that a newer question replaced, closes, so nothing stale waits on the person.
import { formatQuestionAnswers, isPersistentQuestionCard } from "../../../packages/shared/ask-question.ts";
import { liveCardKind } from "../../../packages/shared/live-approval.ts";
import { splitTranscriptAttachments } from "../../web/src/lib/composer-attachments.ts";
import { movesPastCards, personWait } from "../../../packages/shared/person-wait.ts";
import { allowsTool, type ToolIdentity } from "../../../packages/shared/tool-scope.ts";
import type { OptionCardData } from "../../../packages/shared/wire.ts";
import type { HandoffView } from "../coordinator.ts";
import { buildNotification, type Notification } from "../notify.ts";
import type { RequestAuth } from "../request-auth.ts";
import { isStopCommand } from "../stop-command.ts";
import { needsInputQuestion } from "../runtime-coordinator.ts";
import { withDefault } from "../runtime/questions.ts";
import type { BotRecord, Message, Store } from "../store.ts";

const OPEN_QUESTION = "needs-input-";
const NEEDS_INPUT_LINE = /^needs input:/i;

export interface AskCardsDeps {
  store: Pick<Store, "bot" | "messagesFor" | "activePath" | "appendMessage" | "patchMessage">;
  name(botId: string): string | undefined;
  node(id: string): HandoffView | undefined;
  notify(notification: Notification | null): void;
  /** The bot's turn in `threadId` waits on this card's live request. */
  live(threadId: string, requestId: string): boolean;
  /** The parked node's next turn carries the person's answer. */
  answerNode(id: string, text: string): boolean;
  /** Answers a card as a tap on it would, with the same checks on who may answer, through an inbox copy too. The card
   * shows `message`; the engine reads `engineMessage` when there is one. */
  answerCard(input: { auth: RequestAuth; threadId: string; requestId: string; behavior: "answer"; message: string; engineMessage?: string }): Promise<{ ok: true } | { ok: false; status: number; error: string }>;
  /** The conversation a card in `threadId` was asked in: an inbox copy's original. */
  answeredIn(threadId: string, requestId: string): string;
}

/** The name a bot's model calls its question tool by: its engine's, unless the bot's tool selection leaves it out. The
 * Claude CLI names a tool of an MCP server `mcp__<server>__<tool>`. */
export function askToolName(bot: Pick<BotRecord, "modelSelection" | "toolScope"> | null, askToolOf: (instanceId: string) => ToolIdentity | undefined): string | undefined {
  const tool = bot ? askToolOf(bot.modelSelection.instanceId) : undefined;
  if (!bot || !tool || !allowsTool(bot.toolScope, tool)) return undefined;
  return tool.kind === "mcp" ? `mcp__${tool.server}__${tool.name}` : tool.name;
}

/** A question one line of words answers: one question, picked once. */
export function answerableInWords(card: OptionCardData | undefined): card is OptionCardData & { requestId: string } {
  if (liveCardKind(card) !== "question" || card!.fixedOptions) return false;
  const questions = card!.questionRequest?.questions;
  return !questions || (questions.length === 1 && !questions[0]!.multiSelect && questions[0]!.custom !== false);
}

const carriesAttachments = (text: string): boolean => {
  const { images, files } = splitTranscriptAttachments(text);
  return images.length > 0 || files.length > 0;
};

/** What the engine reads after a line typed in the chat while its question waited, which may be about something else. */
export const TYPED_WHILE_ASKED_NOTE = "[Takodachi: the person typed this in the chat while your question waited, so it may not answer it. If it does not, take it as a new message, and ask your question again if you still need to know.]";

const typedAnswer = (card: OptionCardData, text: string): string => {
  const questions = card.questionRequest?.questions;
  return questions ? formatQuestionAnswers(questions, [[text]]) : text;
};

/** The reply up to its NEEDS INPUT line; empty when the line is the whole reply. */
function beforeQuestion(text: string): string {
  const lines = text.split(/\r?\n/);
  return lines.slice(0, Math.max(0, lines.findLastIndex((line) => NEEDS_INPUT_LINE.test(line.trim())))).join("\n").trim();
}

/** A question card's own message, not an inbox copy of one. */
const ownQuestionCard = (message: Message): boolean =>
  Boolean(message.card?.requestId && !message.inbox && !message.card.tool && isPersistentQuestionCard(message.card));

const parkedNodeId = (requestId: string): string =>
  requestId.startsWith(OPEN_QUESTION) ? requestId.slice(OPEN_QUESTION.length).replace(/-\d+$/, "") : "";

/** The person's own line that takes the conversation on: not another bot's, an automation's, a relay's, or their answer
 * to a card. */

export function createAskCards(deps: AskCardsDeps) {
  const { store, notify } = deps;
  /** The card a parked question asks with, in place of its NEEDS INPUT line; `card` presets its state. False when it was
   * there already. */
  function questionCard(node: HandoffView, question: string, card: Partial<OptionCardData> = {}): boolean {
    const requestId = `${OPEN_QUESTION}${node.id}-${node.executions}`;
    if (store.messagesFor(node.threadId).some((message) => message.card?.requestId === requestId)) return false;
    const asked = withDefault(question);
    const options = asked.default && !card.answeredBy ? [asked.default] : [];
    const full: OptionCardData = { title: "Your bot has a question", subtitle: asked.question, options, requestId, requestType: "question", ...card };
    const since = node.startedAt ?? node.createdAt;
    const asking = store.messagesFor(node.threadId).findLast((message) => message.role === "bot" && message.kind === "text" && message.at >= since
      && needsInputQuestion(message.text ?? "") !== undefined);
    const before = asking ? beforeQuestion(asking.text!) : "";
    const jobPart = node.job ? { jobPart: { id: node.id, part: "question" as const } } : {};
    if (asking && !before) {
      store.patchMessage(node.threadId, asking.id, { kind: "options", text: asked.question, card: full, ...jobPart });
      return true;
    }
    if (asking) store.patchMessage(node.threadId, asking.id, { text: before });
    store.appendMessage(node.threadId, { role: "bot", kind: "options", text: asked.question, card: full, ...jobPart });
    return true;
  }

  /** `restored`: a restart parks it again, and nothing already shown is shown twice. */
  function park(node: HandoffView, question: string, restored?: boolean) {
    const bot = store.bot(node.botId);
    if (!bot || node.cards?.length) return;
    const posted = questionCard(node, question, node.decide ? { decider: deps.name(node.requester.botId!) ?? bot.name } : {});
    if (node.decide || (restored && !posted)) return;
    notify(buildNotification("question", bot, node.threadId, withDefault(question).question, { avatarUrl: bot.avatarUrl }));
  }

  /** A bot asked a new question: its earlier open questions in that conversation, which no turn waits on any more, are
   * closed. A parked teammate's own question closes with its work. */
  function askedAgain(threadId: string, requestId: string): void {
    for (const message of store.messagesFor(threadId)) {
      const card = message.card;
      if (!card?.requestId || card.requestId === requestId || card.requestId.startsWith(OPEN_QUESTION) || !ownQuestionCard(message)
        || liveCardKind(card) === null) continue;
      if (deps.live(threadId, card.requestId)) continue;
      store.patchMessage(threadId, message.id, { card: { ...card, answered: "unavailable", dismissed: true } });
    }
  }

  /** The person wrote again after a question nothing waits on any more: they moved on, so it closes as a dismissed card
   * and the conversation stops waiting on them. A question a running turn or parked work still waits on stays open, and
   * one the person has not written past can still be answered. */
  function movedOn(threadId: string): void {
    const path = store.activePath(threadId);
    const cardRows = new Set(path.flatMap((row) => (row.card ? [row.id] : [])));
    let spoken = false;
    for (let index = path.length - 1; index >= 0; index -= 1) {
      const row = path[index]!;
      if (movesPastCards(row, cardRows)) {
        spoken = true;
        continue;
      }
      const card = row.card;
      if (!spoken || !card?.requestId || !ownQuestionCard(row) || personWait(row)?.kind !== "question") continue;
      const parked = parkedNodeId(card.requestId);
      if (deps.live(threadId, card.requestId) || (parked && deps.node(parked)?.status === "waiting")) continue;
      store.patchMessage(threadId, row.id, { card: { ...card, answered: "unavailable", dismissed: true } });
    }
  }

  /** A job ended: a question it left open no longer waits, and its card says why (Stop, an expired wait, or
   * closed), a question its requester was still deciding too. */
  function closed(node: HandoffView): void {
    if (!node.job) return;
    for (const message of store.messagesFor(node.threadId)) {
      const card = message.card;
      if (!card?.requestId || message.jobPart?.id !== node.id || !ownQuestionCard(message)) continue;
      const deciding = card.decider !== undefined && !card.answered;
      if ((!deciding && liveCardKind(card) === null) || deps.live(node.threadId, card.requestId)) continue;
      const { decider: _decider, ...rest } = card;
      store.patchMessage(node.threadId, message.id, { card: node.outcome === "expired" ? { ...rest, expired: true }
        : { ...rest, answered: "unavailable", dismissed: true, ...(node.outcome === "stopped" ? { stopped: true } : {}) } });
    }
  }

  /** The person answered a parked question's card, or its copy: the work it waits on carries their answer. False when no work waits on that card. */
  function answerParked(threadId: string, requestId: string, text: string): boolean {
    const id = parkedNodeId(requestId);
    const node = id ? deps.node(id) : undefined;
    const message = store.messagesFor(threadId).find((candidate) => candidate.card?.requestId === requestId && !candidate.inbox);
    if (!node || node.status !== "waiting" || node.question === undefined || node.cards?.length || !message?.card || !deps.answerNode(node.id, text)) return false;
    store.patchMessage(threadId, message.id, { card: { ...message.card, answered: "answer", answeredText: text, answeredBy: undefined } });
    return true;
  }

  /** A person's line answers an inbox copy it replies to, or the question card the bot's turn in that conversation waits
   * on, as a tap would; a line carrying an attachment is not an answer. A line that replies to no card reaches the engine
   * marked as possibly about something else. Null leaves the line to be sent (steered or queued) as usual. */
  async function typed(auth: RequestAuth, threadId: string, text: string, target: Message | undefined,
    line: { sendId?: string; sender?: Message["sender"] }): Promise<{ status: number; message?: Message; error?: string } | null> {
    if (isStopCommand(text) || carriesAttachments(text)) return null;
    const asked = target
      ? answerableInWords(target.card) ? target : undefined
      : store.messagesFor(threadId).findLast((message) => answerableInWords(message.card) && deps.live(threadId, message.card!.requestId!));
    if (!asked?.card?.requestId) return null;
    const requestId = asked.card.requestId;
    const origin = deps.answeredIn(threadId, requestId);
    if (origin === threadId && !deps.live(threadId, requestId)) return null;
    const again = line.sendId ? store.messagesFor(threadId).find((message) => message.sendId === line.sendId) : undefined;
    if (again) return { status: 202, message: again };
    const answered = await deps.answerCard({ auth, threadId, requestId, behavior: "answer", message: typedAnswer(asked.card, text),
      ...(target ? {} : { engineMessage: typedAnswer(asked.card, `${text} ${TYPED_WHILE_ASKED_NOTE}`) }) });
    if (!answered.ok) return { status: answered.status, error: answered.error };
    const posted = store.appendMessage(threadId, { role: "user", kind: "text", text, replyToId: asked.id,
      ...(line.sendId ? { sendId: line.sendId } : {}), ...(line.sender ? { sender: line.sender } : {}) });
    return { status: 202, message: posted };
  }

  /** A bot's own reply in its own chat ended on a NEEDS INPUT line: the line becomes a question card the person taps or
   * answers in words, as their next message there. */
  function ownQuestion(botId: string, threadId: string, turnId: string): void {
    const reply = store.activePath(threadId).findLast((message) => message.role === "bot" && message.kind === "text" && message.turnId === turnId);
    const question = reply ? needsInputQuestion(reply.text ?? "") : undefined;
    if (!reply || question === undefined) return;
    questionCard({ id: `${botId}-${turnId}`, threadId, botId, executions: 1, createdAt: reply.at, startedAt: reply.at } as HandoffView, question);
  }

  return { park, closed, askedAgain, movedOn, answerParked, typed, ownQuestion };
}
