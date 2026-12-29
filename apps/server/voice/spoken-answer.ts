import { isOnlyStop } from "../../../packages/shared/call-consent.ts";
import { isStopCommand } from "../stop-command.ts";
import type { OpenCard } from "./running-call.ts";

const sameWords = (one: string, other: string): boolean => one.trim().replace(/[.!]+$/, "").toLowerCase() === other.trim().toLowerCase();

export const asksToStop = ({ options }: OpenCard, words: ReadonlyArray<string | undefined>): boolean => {
  const spoken = words.filter((text) => text !== undefined);
  return spoken.some((text) => isOnlyStop(text) || isStopCommand(text)) && !spoken.some((text) => options.some((option) => sameWords(text, option)));
};
