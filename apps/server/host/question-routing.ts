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
  live(threadId: string, requestId: string): boolean;
  unattended(botId: string, threadId: string): boolean;
  answerLive(threadId: string, requestId: string, text: string): Promise<boolean>;
  /** Hands `text` to the turn running in `threadId`, read at its next step as a person's line sent mid-turn is; false when
   * its engine cannot take it now. */
  steer(threadId: string, text: string, unread: () => void): Promise<boolean>;
  /** The bot's owner drove this turn (owner-control.ts), so a choice the bot can make is its own to make. */
  ownerDriven(botId: string, threadId: string): boolean;
  request(threadId: string): string | undefined;
}

export type WaitingQuestion = { botId: string; bot: string; threadId: string; thread: string; question: string; since: number };
const WAITING_SHOWN = 10;

export function createQuestionRouting(deps: QuestionRoutingDeps) {
  const { store } = deps;

  function notAsked(input: { botId: string; threadId: string; level: ApprovalMode; question: string; asked?: Parameters<typeof ownChoice>[0] }): string | undefined {
    if (input.level !== "full" || personOnly(input.question)) return undefined;
    const node = deps.active().find((n) => n.threadId === input.threadId && n.botId === input.botId && n.status === "running" && n.job);
    if (!node) return ownChoice(input.asked) ? ownersChoice(input) : undefined;
    if (node.origin?.kind === "outside") return undefined;
    return `Not asked: at this level nobody is interrupted. Take the sensible default yourself, carry on, and say in one plain line what you chose. If you truly cannot choose, end your turn with NEEDS INPUT: and the question: @${deps.name(node.requester.botId!) ?? "your requester"} answers it, or asks the person.`;
  }

  const decided = new Map<string, string>();
  function ownersChoice(input: { botId: string; threadId: string; question: string }): string | undefined {
    const request = deps.request(input.threadId);
    if (!request || asksThePerson(input.question) || !deps.ownerDriven(input.botId, input.threadId)) return undefined;
    if (decided.get(input.threadId) === request) return undefined;
    if (decided.size > 1_000) decided.clear();
    decided.set(input.threadId, request);
    return "Not asked: the person wants you to decide choices like this yourself. Pick what best fits their request, what they said before and your memory, carry on, and say in one plain line what you chose so they can change it. Ask again only for something only they know that you cannot look up.";
  }

  async function intoTurn(job: HandoffView, from: BotRef, text: string, noted: (asked?: string) => string, unread: () => void): Promise<boolean> {
    if (job.status !== "running") return false;
    const card = store.messagesFor(job.threadId).findLast((row) => !row.inbox && answerableInWords(row.card) && deps.live(job.threadId, row.card!.requestId!));
    if (!card) return deps.steer(job.threadId, noted(), unread);
    const question = card.card!.subtitle || card.card!.title;
    if (personOnly(question) || !(await deps.answerLive(job.threadId, card.card!.requestId!, noted(question)))) return false;
    answeredBy(job.threadId, card.id, from, text);
    return true;
  }

  function answeredBy(threadId: string, messageId: string, from: BotRef, text: string): void {
    const card = store.messagesFor(threadId).find((row) => row.id === messageId)?.card;
    if (card) store.patchMessage(threadId, messageId, { card: { ...card, answered: "answer", answeredText: text, answeredBy: { kind: "bot", name: from.name } } });
  }

  function markCardAnswered(job: HandoffView, from: BotRef, text: string): void {
    const asked = store.messagesFor(job.threadId).findLast((row) => row.card?.requestId?.startsWith(`needs-input-${job.id}-`) && !row.inbox && !row.card.answered);
    if (asked) answeredBy(job.threadId, asked.id, from, text);
  }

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

  return { notAsked, intoTurn, markCardAnswered, answerForPerson, waitingForPerson };
}
