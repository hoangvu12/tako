import type { Message } from "../../store.ts";
import { readChat } from "./chat.ts";
import { lookAtCommands } from "./commands.ts";
import type { CallInProgress, LookUp, LookUpReaders } from "./contract.ts";
import { lookAtEdits } from "./edits.ts";
import { lookInHistory } from "./history.ts";
import { lookAtWork } from "./work.ts";

export const LOOK_UPS: readonly LookUp[] = [lookAtWork, readChat, lookInHistory, lookAtCommands, lookAtEdits];

export interface LookUpAsked {
  name: string;
  args: unknown;
}

export interface CallLookingUp extends CallInProgress {
  mayKnow(message: Message): boolean;
}

export type AnswerLookUp = (asked: LookUpAsked, call: CallLookingUp) => Promise<string>;

const ONLY_HERE = "Only what this computer holds was looked at. You have more chats and work on another computer, so do not say that there is nothing there.";

export const createLookUps = (readers: LookUpReaders): AnswerLookUp => async ({ name, args }, call) => {
  const lookUp = LOOK_UPS.find((one) => one.name === name);
  if (!lookUp) throw new Error(`no look-up is named ${name}`);
  const answer = await lookUp.answer(args, call, {
    ...readers,
    path: (threadId) => threadId === call.threadId ? readers.path(threadId).filter((message) => call.mayKnow(message)) : readers.path(threadId),
  });
  if ("refused" in answer) return answer.refused;
  const isPartial = lookUp !== readChat && !readers.isAllHere(call);
  if ("report" in answer) return isPartial ? `${answer.report}\n${ONLY_HERE}` : answer.report;
  return JSON.stringify(isPartial && answer.advice ? { ...answer, advice: `${answer.advice} ${ONLY_HERE}` } : answer);
};
