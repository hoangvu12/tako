const SEPARATOR = ", ".length;

export const wordsIn = (text: string): string[] => [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)].filter(({ isWordLike }) => isWordLike).map(({ segment }) => segment);

export function isMostlyIn(text: string, words: string): boolean {
  const known = new Set(wordsIn(text.toLowerCase())), asked = wordsIn(words.toLowerCase());
  return asked.filter((word) => known.has(word)).length * 3 > asked.length * 2;
}

export function withoutPhrase(text: string, phrase: string): string | null {
  const words = wordsIn(text), sought = wordsIn(phrase.toLowerCase());
  const at = words.findIndex((_, from) => sought.length > 0 && sought.every((word, nth) => words[from + nth]?.toLowerCase() === word));
  return at < 0 ? null : [...words.slice(0, at), ...words.slice(at + sought.length)].join(" ");
}

export function eachOnce(words: readonly string[]): string[] {
  const spelled = words.map((word) => word.toLowerCase());
  return words.filter((_, at) => spelled.indexOf(spelled[at]!) === at);
}

export function wordsToHear(words: ReadonlyArray<string | undefined>): string[] {
  const clean = words.map((word) => word?.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim());
  return eachOnce(clean.filter((word): word is string => Boolean(word)));
}

export function wordsWithin(words: readonly string[], { most = Infinity, longest = Infinity, chars = Infinity }: { most?: number; longest?: number; chars?: number }): string[] {
  let left = chars;
  return words.filter((word) => word.length <= longest).slice(0, most).filter((word) => (left -= word.length + SEPARATOR) >= 0);
}
