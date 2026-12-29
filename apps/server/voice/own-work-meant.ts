import { TURNS_READ_FOR_A_TASK } from "./call-task.ts";
import type { OpenCall } from "./contract.ts";

export interface WorkAround {
  otherBotNames(botId: string): readonly string[];
  knowsOtherComputers(): boolean;
  chatsAtWork(): Iterable<string>;
}

export function createOwnWorkMeant({ otherBotNames, knowsOtherComputers, chatsAtWork }: WorkAround) {
  return (botId: string, threadId: string, said: OpenCall["history"]): boolean => {
    if (!knowsOtherComputers()) return false;
    for (const chat of chatsAtWork()) if (chat !== threadId) return false;
    const talk = said.slice(-TURNS_READ_FOR_A_TASK).map(({ text }) => text).join("\n").toLowerCase();
    return !otherBotNames(botId).some((name) => talk.includes(name.toLowerCase()));
  };
}
