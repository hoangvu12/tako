import { FOR_THE_USER_FIRST } from "./job-tools.ts";
import { wordsIn } from "./words.ts";

const SENTENCES = 2;
const LONG_WORDS = 30;
const SHORTEN_MS = 6_000;

export async function gistOf(answer: string, write: ((prompt: string, options: { timeoutMs: number }) => Promise<string>) | null): Promise<string> {
  if (wordsIn(answer).length <= LONG_WORDS) return answer.trim();
  const start = [...new Intl.Segmenter(undefined, { granularity: "sentence" }).segment(answer)].slice(0, SENTENCES).map(({ segment }) => segment).join("").trim();
  if (!write) return start;
  const shorter = await write(
    `Say the result below aloud to the person who asked for it: one or two short sentences, at most ${LONG_WORDS} words, in the language it is written in. ${FOR_THE_USER_FIRST} Answer with only the words to say.\n\n${answer.slice(0, 4_000)}`,
    { timeoutMs: SHORTEN_MS },
  ).catch(() => "");
  return shorter.trim() || start;
}
