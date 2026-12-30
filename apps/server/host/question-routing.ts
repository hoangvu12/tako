import { asksThePerson, ownChoice, personOnly } from "../runtime/questions.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import { answerableInWords } from "./ask-cards.ts";

export interface QuestionRoutingDeps {
  store: Pick<Store, "tasks" | "messagesFor">;
  live(threadId: string, requestId: string): boolean;
  unattended(botId: string, threadId: string): boolean;
  ownerDriven(botId: string, threadId: string): boolean;
  request(threadId: string): string | undefined;
}

export type WaitingQuestion = { botId: string; bot: string; threadId: string; thread: string; question: string; since: number };
const WAITING_SHOWN = 10;

export function createQuestionRouting(deps: QuestionRoutingDeps) {
  const { store } = deps;

  function notAsked(input: { botId: string; threadId: string; fullAccess: boolean; question: string; asked?: Parameters<typeof ownChoice>[0] }): string | undefined {
    return input.fullAccess && !personOnly(input.question) && ownChoice(input.asked) ? ownersChoice(input) : undefined;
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

  return { notAsked, waitingForPerson };
}
