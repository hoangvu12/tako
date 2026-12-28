import type { Message } from "../../store.ts";
import type { BotReads } from "./bot-reads.ts";
import { lookAtCommands } from "./commands.ts";
import type { CalledChat, CallInProgress, CallTool, LookUp, LookUpAsked, LookUpReaders } from "./contract.ts";
import { lookInEarlierCalls } from "./earlier-calls.ts";
import { lookAtEdits } from "./edits.ts";
import { lookAtWork } from "./work.ts";

const OWN_LOOK_UPS: readonly LookUp[] = [lookAtWork, lookInEarlierCalls, lookAtCommands, lookAtEdits];
export const CALL_LOOK_UPS: readonly CallTool[] = OWN_LOOK_UPS.map(({ name, description, parameters }) => ({ name, description, parameters }));

export interface CallLookingUp extends CallInProgress {
  mayKnow(message: Message): boolean;
}

export type AnswerLookUp = (asked: LookUpAsked, call: CallLookingUp) => Promise<string>;

const ONLY_HERE = "Only what this computer holds was looked at. You have more chats and work on another computer, so do not say that there is nothing there.";

export const createLookUps = (readers: LookUpReaders, bot: BotReads<CallLookingUp>): { tools(call: CalledChat): readonly CallTool[]; answer: AnswerLookUp } => ({
  tools: (call) => [...CALL_LOOK_UPS, ...bot.tools(call)],
  async answer(asked, call) {
    const lookUp = OWN_LOOK_UPS.find(({ name }) => name === asked.name);
    if (!lookUp) return bot.answer(asked, call);
    const answer = await lookUp.answer(asked.args, call, {
      ...readers,
      path: (threadId) => threadId === call.threadId ? readers.path(threadId).filter((message) => call.mayKnow(message)) : readers.path(threadId),
    });
    if ("refused" in answer) return answer.refused;
    const isPartial = !readers.isAllHere(call);
    if ("report" in answer) return isPartial ? `${answer.report}\n${ONLY_HERE}` : answer.report;
    return JSON.stringify(isPartial && answer.advice ? { ...answer, advice: `${answer.advice} ${ONLY_HERE}` } : answer);
  },
});
