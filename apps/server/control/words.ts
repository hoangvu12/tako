const SPACES = /\s+/gu, INVISIBLE = /[\u00ad\u200b-\u200d\u2060]/gu, LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const WRITTEN_WITHOUT_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

export const inOneLine = (text: string): string => text.replace(SPACES, " ").trim();
export const plainName = (text: string): string => inOneLine(text).replace(INVISIBLE, "").toLowerCase().replace(/[\s.…:*]+$/u, "");

const goesOn = (edge: string, besideDigit: boolean) => (LETTER_OR_DIGIT.test(edge[0] ?? "") && !WRITTEN_WITHOUT_SPACES.test(edge[0]!)) || (besideDigit && /^[.,]\d/u.test(edge));

export function holdsWords(text: string, wanted: string): boolean {
  const low = text.toLowerCase(), search = inOneLine(wanted).toLowerCase();
  for (let at = low.indexOf(search); search && at >= 0; at = low.indexOf(search, at + 1)) {
    const before = `${low[at - 1] ?? ""}${low[at - 2] ?? ""}`, after = low.slice(at + search.length, at + search.length + 2);
    if (!goesOn(before, /\d/u.test(search[0]!)) && !goesOn(after, /\d/u.test(search.at(-1)!))) return true;
  }
  return false;
}
