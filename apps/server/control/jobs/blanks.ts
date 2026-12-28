import type { JobWords } from "../../../../packages/shared/known-jobs.ts";
import { withoutSecrets } from "../../permissions/typed-passwords.ts";
import { inOneLine } from "../words.ts";

export type Filled = Readonly<Record<string, string>>;

const FIRST_MARK = 0xe000, MARKS = /[\ue000-\uf8ff]/gu, NUMBERS = /\d+(?:[.,:]\d+)*/gu;
export const MOST_BLANKS = 40;

const markOf = (at: number) => String.fromCharCode(FIRST_MARK + at);
const nameAt = (mark: string, blanks: readonly string[]) => blanks[mark.charCodeAt(0) - FIRST_MARK] ?? "";
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const whole = (text: string, flags: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(text)}(?![\\p{L}\\p{N}])`, flags);

export const standsIn = (text: string, words: string): boolean => words !== "" && whole(words, "iu").test(text);
export const hasBlank = (text: string): boolean => text.search(MARKS) >= 0;
export const isOnlyBlanks = (text: string): boolean => hasBlank(text) && !/[\p{L}\p{N}]/u.test(text.replace(MARKS, ""));
export const isOneBlank = (text: string): boolean => text.length === 1 && hasBlank(text);
export const withoutNumbers = (text: string): string => inOneLine(text).replace(NUMBERS, "#");

const longestFirst = (blanks: readonly string[], filled: Filled) =>
  blanks.map((name, at) => ({ at, value: filled[name] ?? "" })).filter(({ value }) => value.trim()).sort((one, other) => other.value.length - one.value.length);
export function blankOut(text: string, blanks: readonly string[], filled: Filled): string {
  return longestFirst(blanks, filled).reduce((left, { at, value }) => left.replace(whole(inOneLine(value), "giu"), markOf(at)), inOneLine(text).replace(MARKS, ""));
}
export const namesABlank = (text: string, blanks: readonly string[], filled: Filled): boolean =>
  isOnlyBlanks(text) || (text.match(MARKS) ?? []).some((mark) => /\p{L}/u.test(filled[nameAt(mark, blanks)] ?? ""));
export function withoutNames(text: string, names: readonly string[]): string {
  const longNamesFirst = names.map(inOneLine).filter(Boolean).sort((one, other) => other.length - one.length);
  return inOneLine(longNamesFirst.reduce((left, name) => left.replace(whole(name, "gu"), " "), inOneLine(text)));
}
export function pageLine(line: string, blanks: readonly string[], filled: Filled): string {
  const isCount = (name: string) => /^\d{1,2}$/u.test((filled[name] ?? "").trim());
  return blankOut(String(withoutSecrets(line)), blanks, filled).replace(MARKS, (mark) => isCount(nameAt(mark, blanks)) ? "#" : mark);
}
export const fillIn = (text: string, blanks: readonly string[], filled: Filled): string => text.replace(MARKS, (mark) => filled[nameAt(mark, blanks)] ?? "");
export const named = (text: string, blanks: readonly string[]): string => text.replace(MARKS, (mark) => `<${nameAt(mark, blanks)}>`);

export const wordsOf = (text: string, blanks: readonly string[]): JobWords => text.split(/([\ue000-\uf8ff])/u).filter(Boolean).map((part) => hasBlank(part) ? { blank: nameAt(part, blanks) } : part);

const partsOf = (url: string) => /^(\w+:\/\/[^/?#]+)?(.*)$/su.exec(url)!;
export function blankOutAddress(url: string, blanks: readonly string[], filled: Filled): string {
  const asWhole = blanks.findIndex((name) => filled[name] === url), [, origin = "", rest = ""] = partsOf(url);
  if (asWhole >= 0) return markOf(asWhole);
  return origin + longestFirst(blanks, filled).reduce((left, { at, value }) => {
    const encoded = encodeURIComponent(value);
    return [encoded, encoded.replaceAll("%20", "+"), value].reduce((path, form) => path.replace(whole(form, "giu"), markOf(at)), left);
  }, rest);
}
export function fillInAddress(url: string, blanks: readonly string[], filled: Filled): string {
  const [, origin = "", rest = ""] = partsOf(url);
  return isOnlyBlanks(url) ? fillIn(url, blanks, filled) : origin + rest.replace(MARKS, (mark) => encodeURIComponent(filled[nameAt(mark, blanks)] ?? ""));
}
