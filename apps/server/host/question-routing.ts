// Who answers a bot's question. At Full access ("Just do it") a question asked with an ask tool in work handed on that the
// person started is not put to them: the bot takes its default, or hands a real choice to its requester.
// Otherwise a question waits for the person. What the asking bot sends to a job that asked something in words reaches the
// bot that asked, which judges whether it answers; a card only the person may press stays theirs.
// A Chief may also answer, for the person, a question a teammate it manages puts to them in a thread the Chief did not open.
import type { ApprovalMode } from "../../../packages/shared/approval-mode.ts";
import type { BotRef } from "../../../packages/shared/bot-work.ts";
import type { HandoffView } from "../coordinator.ts";
import { peerDeliveryReceipt, type PeerDeliveryReceipt } from "../peer-delivery.ts";
import { asksThePerson, ownChoice, personOnly } from "../runtime/questions.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import { answerableInWords } from "./ask-cards.ts";

export interface QuestionRoutingDeps {
  store: Pick<Store, "tasks" | "messagesFor" | "patchMessage" | "appendMessage" | "taskByThread">;
  active(): HandoffView[];
  name(botId: string): string | undefined;
  /** The bot's turn in `threadId` waits on this card's live request. */
  live(threadId: string, requestId: string): boolean;
  /** The bot's work in `threadId` was started by an outside event or runs with no person behind it. */
  unattended(botId: string, threadId: string): boolean;
  /** Answers the live question request a turn waits on; true when the turn took the answer. */
  answerLive(threadId: string, requestId: string, text: string): Promise<boolean>;
  /** Hands `text` to the turn running in `threadId`, read at its next step as a person's line sent mid-turn is; false when
   * its engine cannot take it now. */
  steer(threadId: string, text: string): Promise<boolean>;
  /** The bot's owner drove this turn (owner-control.ts), so a choice the bot can make is its own to make. */
  ownerDriven(botId: string, threadId: string): boolean;
  /** The request a turn in `threadId` runs for; a second question in the same request reaches the person. */
  request(threadId: string): string | undefined;
}

export type WaitingQuestion = { botId: string; bot: string; threadId: string; thread: string; question: string; since: number };
const WAITING_SHOWN = 10;

export function createQuestionRouting(deps: QuestionRoutingDeps) {
  const { store } = deps;

  /** At Full access a question asked with an ask tool in work handed on, which the person started, is answered at once
   * with this instead of a card; undefined shows the card. What only the person can give still reaches them, and so
   * does every question in work an outside event started or in work that runs in their private chat. */
  function notAsked(input: { botId: string; threadId: string; level: ApprovalMode; question: string; asked?: Parameters<typeof ownChoice>[0] }): string | undefined {
    if (input.level !== "full" || personOnly(input.question)) return undefined;
    const node = deps.active().find((n) => n.threadId === input.threadId && n.botId === input.botId && n.status === "running" && n.job);
    if (!node) return ownChoice(input.asked) ? ownersChoice(input) : undefined;
    if (node.origin?.kind === "outside") return undefined;
    return `Not asked: at this level nobody is interrupted. Take the sensible default yourself, carry on, and say in one plain line what you chose. If you truly cannot choose, end your turn with NEEDS INPUT: and the question: @${deps.name(node.requester.botId!) ?? "your requester"} answers it, or asks the person.`;
  }

  const decided = new Map<string, string>();
  /** At Full access, in a turn the owner drove, the first question of a request that is a choice the bot can make
   * (no deletion, money, send or anything only the person has) is answered with this: decide, carry on, say what. */
  function ownersChoice(input: { botId: string; threadId: string; question: string }): string | undefined {
    const request = deps.request(input.threadId);
    if (!request || asksThePerson(input.question) || !deps.ownerDriven(input.botId, input.threadId)) return undefined;
    if (decided.get(input.threadId) === request) return undefined;
    if (decided.size > 1_000) decided.clear();
    decided.set(input.threadId, request);
    return "Not asked: the person wants you to decide choices like this yourself. Pick what best fits their request, what they said before and your memory, carry on, and say in one plain line what you chose so they can change it. Ask again only for something only they know that you cannot look up.";
  }

  /** What the asking bot sent goes into the turn this job is running: to the question card that turn waits on, or to its
   * engine, which reads it at its next step. False when the turn cannot take it now, or only the person can answer. */
  async function intoTurn(job: HandoffView, from: BotRef, text: string, noted: (asked?: string) => string): Promise<boolean> {
    if (job.status !== "running") return false;
    const card = store.messagesFor(job.threadId).findLast((row) => !row.inbox && answerableInWords(row.card) && deps.live(job.threadId, row.card!.requestId!));
    if (!card) return deps.steer(job.threadId, noted());
    const question = card.card!.subtitle || card.card!.title;
    if (personOnly(question) || !(await deps.answerLive(job.threadId, card.card!.requestId!, noted(question)))) return false;
    answeredBy(job.threadId, card.id, from, text);
    return true;
  }

  function answeredBy(threadId: string, messageId: string, from: BotRef, text: string): void {
    const card = store.messagesFor(threadId).find((row) => row.id === messageId)?.card;
    if (card) store.patchMessage(threadId, messageId, { card: { ...card, answered: "answer", answeredText: text, answeredBy: { kind: "bot", name: from.name } } });
  }

  /** The question this job was parked on went on with what the asking bot sent. */
  function wentOn(job: HandoffView, from: BotRef, text: string): void {
    const asked = store.messagesFor(job.threadId).findLast((row) => row.card?.requestId?.startsWith(`needs-input-${job.id}-`) && !row.inbox && !row.card.answered);
    if (asked) answeredBy(job.threadId, asked.id, from, text);
  }

  /** The question card `botId`'s turn in `threadId` waits on that a Chief may answer for the person: answerable in words, not
   * one only the person can answer, and not in work an outside event started, whose questions stay theirs. */
  function forPerson(botId: string, threadId: string): { row: Message; question: string } | undefined {
    if (deps.unattended(botId, threadId)) return undefined;
    const row = store.messagesFor(threadId).findLast((one) => !one.inbox && answerableInWords(one.card) && deps.live(threadId, one.card!.requestId!));
    const question = row?.card ? row.card.subtitle || row.card.title : "";
    return row && !personOnly(question) ? { row, question } : undefined;
  }

  function waitingForPerson(chief: BotRecord, teammates: readonly BotRecord[], readable: (threadId: string) => boolean = () => true): WaitingQuestion[] {
    return teammates.flatMap((teammate) => store.tasks(teammate.id)
      .filter((task) => task.activity === "waiting-on-you" && task.archivedAt === undefined && task.openedBy?.botId !== chief.id && readable(task.threadId))
      .flatMap((task) => {
        const asked = forPerson(teammate.id, task.threadId);
        return asked ? [{ botId: teammate.id, bot: teammate.name, threadId: task.threadId, thread: task.title, question: asked.question, since: asked.row.at }] : [];
      })).slice(0, WAITING_SHOWN);
  }

  /** A Chief answers, for the person, the question card `target` waits on in `threadId`: a thread the Chief did not open on
   * it, such as the person's own chat with it. The caller checks that the Chief manages `target` and may read that thread.
   * Undefined when the thread waits on no question the Chief may answer, so the usual thread rules apply: a sign-in, an
   * approval or a question only the person can answer stays theirs. The card shows the Chief's answer, and the person's own
   * answer still replaces it. */
  async function answerForPerson(input: { sender: BotRecord; senderThreadId: string; target: BotRecord; threadId: string; message: string }): Promise<PeerDeliveryReceipt | undefined> {
    const { sender, target, threadId, message } = input;
    const task = store.taskByThread(target.id, threadId);
    if (!task || task.archivedAt !== undefined || task.openedBy?.botId === sender.id) return undefined;
    const asked = forPerson(target.id, threadId);
    if (!asked) return undefined;
    const { row, question } = asked, card = row.card!;
    if (!(await deps.answerLive(threadId, card.requestId!, `@${sender.name} answered for the person: ${message}`))) {
      return peerDeliveryReceipt({ botId: target.id, botName: target.name, outcome: "failed", threadId,
        detail: `${target.name}'s question "${question}" was answered or closed meanwhile; nothing was sent` });
    }
    answeredBy(threadId, row.id, { botId: sender.id, name: sender.name }, message);
    store.appendMessage(input.senderThreadId, { role: "bot", kind: "activity", event: { kind: "answered-for-you", peer: { botId: target.id, name: target.name } } });
    return peerDeliveryReceipt({ botId: target.id, botName: target.name, outcome: "injected", threadId,
      detail: `answered its question "${question}" for the person; it carries on with your answer, and the person can still give their own in that thread` });
  }

  return { notAsked, intoTurn, wentOn, answerForPerson, waitingForPerson };
}
