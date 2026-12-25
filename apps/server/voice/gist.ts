const SENTENCES = 2;
const LONG_WORDS = 30;
const SHORTEN_MS = 6_000;

const pieces = (text: string, granularity: "sentence" | "word") => new Intl.Segmenter(undefined, { granularity }).segment(text);
const wordCount = (text: string): number => [...pieces(text, "word")].filter((word) => word.isWordLike).length;

/** The answer as said aloud word for word: its first two sentences, shortened by `write` when they run long. */
export async function gistOf(answer: string, write: ((prompt: string, options: { timeoutMs: number }) => Promise<string>) | null): Promise<string> {
  const start = [...pieces(answer, "sentence")].slice(0, SENTENCES).map(({ segment }) => segment).join("").trim();
  if (!write || wordCount(start) <= LONG_WORDS) return start;
  const shorter = await write(
    `Say the result below aloud to the person who asked for it: one or two short sentences, at most ${LONG_WORDS} words, in the language it is written in. Answer with only the words to say.\n\n${answer.slice(0, 4_000)}`,
    { timeoutMs: SHORTEN_MS },
  ).catch(() => "");
  return shorter.trim() || start;
}
