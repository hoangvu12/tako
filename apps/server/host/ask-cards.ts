import { formatQuestionAnswers, isPersistentQuestionCard } from "../../../packages/shared/ask-question.ts";
import { liveCardKind } from "../../../packages/shared/live-approval.ts";
import { splitTranscriptAttachments } from "../../web/src/lib/composer-attachments.ts";
import { movesPastCards, personWait } from "../../../packages/shared/person-wait.ts";
import { isMessengerPlatform } from "../../../packages/shared/messengers.ts";
import type { LineVia, OptionCardData } from "../../../packages/shared/wire.ts";
import { whyUnfit, writtenAnswer } from "../messengers/cards.ts";
import type { RequestAuth } from "../request-auth.ts";
import { isStopCommand } from "../stop-command.ts";
import { needsInputQuestion } from "../runtime-coordinator.ts";
import { withDefault } from "../runtime/questions.ts";
import type { Message, Store } from "../store.ts";

export const UNFIT_ANSWER = 422;
const OPEN_QUESTION = "needs-input-";
const NEEDS_INPUT_LINE = /^needs input:/i;

export interface AskCardsDeps {
  store: Pick<Store, "messagesFor" | "activePath" | "appendMessage" | "patchMessage">;
  /** The bot's turn in `threadId` waits on this card's live request. */
  live(threadId: string, requestId: string): boolean;
  /** Answers a card as a tap on it would, with the same checks on who may answer, through an inbox copy too. The card
   * shows `message`; the engine reads `engineMessage` when there is one. */
  answerCard(input: { auth: RequestAuth; threadId: string; requestId: string; behavior: "answer"; message: string; engineMessage?: string }): Promise<{ ok: true } | { ok: false; status: number; error: string }>;
  /** The conversation a card in `threadId` was asked in: an inbox copy's original. */
  answeredIn(threadId: string, requestId: string): string;
}

export function answerableInWords(card: OptionCardData | undefined): card is OptionCardData & { requestId: string } {
  if (liveCardKind(card) !== "question" || card!.fixedOptions) return false;
  const questions = card!.questionRequest?.questions;
  return !questions || (questions.length === 1 && !questions[0]!.multiSelect && questions[0]!.custom !== false);
}

const carriesAttachments = (text: string): boolean => {
  const { images, files } = splitTranscriptAttachments(text);
  return images.length > 0 || files.length > 0;
};

export const TYPED_WHILE_ASKED_NOTE = "[Tako app: the person typed this in the chat while your question waited, so it may not answer it. If it does not, take it as a new message, and ask your question again if you still need to know.]";

const typedAnswer = (card: OptionCardData, text: string): string => {
  const questions = card.questionRequest?.questions;
  return questions ? formatQuestionAnswers(questions, [[text]]) : text;
};

function beforeQuestion(text: string): string {
  const lines = text.split(/\r?\n/);
  return lines.slice(0, Math.max(0, lines.findLastIndex((line) => NEEDS_INPUT_LINE.test(line.trim())))).join("\n").trim();
}

const ownQuestionCard = (message: Message): boolean =>
  Boolean(message.card?.requestId && !message.inbox && !message.card.tool && !message.card.fixedOptions && isPersistentQuestionCard(message.card));

export function createAskCards(deps: AskCardsDeps) {
  const { store } = deps;
  function ownQuestion(botId: string, threadId: string, turnId: string): void {
    const reply = store.activePath(threadId).findLast((message) => message.role === "bot" && message.kind === "text" && message.text && message.turnId === turnId);
    const question = needsInputQuestion(reply?.text ?? "");
    if (!reply || question === undefined) return;
    const asked = withDefault(question), before = beforeQuestion(reply.text!);
    const card: OptionCardData = { title: "Your bot has a question", subtitle: asked.question, options: asked.default ? [asked.default] : [], requestId: `${OPEN_QUESTION}${botId}-${turnId}`, requestType: "question" };
    if (!before) return void store.patchMessage(threadId, reply.id, { kind: "options", text: asked.question, card });
    store.patchMessage(threadId, reply.id, { text: before });
    store.appendMessage(threadId, { role: "bot", kind: "options", text: asked.question, card });
  }

  function askedAgain(threadId: string, requestId: string): void {
    for (const message of store.messagesFor(threadId)) {
      const card = message.card;
      if (!card?.requestId || card.requestId === requestId || card.requestId.startsWith(OPEN_QUESTION) || !ownQuestionCard(message)
        || liveCardKind(card) === null) continue;
      if (deps.live(threadId, card.requestId)) continue;
      store.patchMessage(threadId, message.id, { card: { ...card, answered: "unavailable", dismissed: true } });
    }
  }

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
      if (deps.live(threadId, card.requestId)) continue;
      store.patchMessage(threadId, row.id, { card: { ...card, answered: "unavailable", dismissed: true } });
    }
  }

  async function typed(auth: RequestAuth, threadId: string, text: string, target: Message | undefined,
    line: { sendId?: string; sender?: Message["sender"]; via?: LineVia }): Promise<{ status: number; message?: Message; error?: string } | null> {
    if (isStopCommand(text) || carriesAttachments(text)) return null;
    const askedAsList = isMessengerPlatform(line.via);
    const answerable = (card: OptionCardData | undefined): card is OptionCardData => askedAsList ? liveCardKind(card) === "question" : answerableInWords(card);
    const asked = target
      ? answerable(target.card) ? target : undefined
      : store.messagesFor(threadId).findLast((message) => answerable(message.card) && deps.live(threadId, message.card!.requestId!));
    if (!asked?.card?.requestId) return null;
    const requestId = asked.card.requestId;
    const origin = deps.answeredIn(threadId, requestId);
    if (origin === threadId && !deps.live(threadId, requestId)) return null;
    const again = line.sendId ? store.messagesFor(threadId).find((message) => message.sendId === line.sendId) : undefined;
    if (again) return { status: 202, message: again };
    const unfit = askedAsList && whyUnfit(asked.card, text);
    if (unfit) return { status: UNFIT_ANSWER, error: unfit };
    const answer = askedAsList ? writtenAnswer(asked.card, text) : typedAnswer(asked.card, text);
    if (answer === null) return null;
    const answered = await deps.answerCard({ auth, threadId, requestId, behavior: "answer", message: answer,
      ...(target ? {} : { engineMessage: askedAsList ? `${answer}\n\n${TYPED_WHILE_ASKED_NOTE}` : typedAnswer(asked.card, `${text} ${TYPED_WHILE_ASKED_NOTE}`) }) });
    if (!answered.ok) return { status: answered.status, error: answered.error };
    const posted = store.appendMessage(threadId, { role: "user", kind: "text", text, replyToId: asked.id,
      ...(line.sendId ? { sendId: line.sendId } : {}), ...(line.sender ? { sender: line.sender } : {}), ...(line.via ? { via: line.via } : {}) });
    return { status: 202, message: posted };
  }

  return { askedAgain, movedOn, typed, ownQuestion };
}
