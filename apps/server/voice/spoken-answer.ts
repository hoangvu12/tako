import { isOnlyStop } from "../../../packages/shared/call-consent.ts";
import { isStopCommand } from "../stop-command.ts";
import type { OpenCard } from "./running-call.ts";
import type { OtherBot } from "./stop-another-bot.ts";
import { withoutPhrase } from "./words.ts";

type Words = ReadonlyArray<string | undefined>;

const sameWords = (one: string, other: string): boolean => one.trim().replace(/[.!]+$/, "").toLowerCase() === other.trim().toLowerCase();
const isBareStop = (text: string): boolean => isOnlyStop(text) || isStopCommand(text);
const offers = ({ options }: OpenCard, words: Words): boolean => words.some((text) => text !== undefined && options.some((option) => sameWords(text, option)));

export const asksToStop = (question: OpenCard, words: Words): boolean => words.some((text) => text !== undefined && isBareStop(text)) && !offers(question, words);

export function botsToStop(question: OpenCard, words: Words, others: readonly OtherBot[]): OtherBot[] {
  if (offers(question, words)) return [];
  const stoppable = others.filter(({ name }) => !question.options.some((option) => withoutPhrase(option, name) !== null));
  const namedIn = (text = "") => stoppable.filter(({ name }) => isBareStop(withoutPhrase(text, name) ?? ""));
  return words.map(namedIn).find((named) => named.length) ?? [];
}
