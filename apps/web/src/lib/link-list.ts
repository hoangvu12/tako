import { isPersonalLink } from "../../../../packages/shared/link-preview";
import type { Link } from "../../../../packages/shared/cards/links";
import { parsePullRequestUrl } from "./github-refs";

const LIST_OR_QUOTE = /^ {0,3}(?:[-*+][ \t]|\d{1,9}[.)][ \t]|>)/;
const BULLET = /^ {0,3}[-*+][ \t]/;
const ITEM = /^ {0,3}[-*+][ \t]+(\*\*|__)?\[((?:\\.|[^\\[\]])+)\]\((https:\/\/[^\s()]+)\)(.*)$/;
const BETWEEN = /^\s*(?:[,:;–—]|-(?=\s))\s*/;
const SIGN = String.raw`(?:(?:US|CA|AU|NZ|HK|S|R)?\$|[€£¥₩₹₫₽₺₴฿]|zł|kr|USD|EUR|GBP|JPY|CHF|CAD|AUD|VND|SGD|INR|PLN)`;
const NUMBER = String.raw`\d(?:[\d.,\u00a0\u202f]*\d)?`;
const PRICE = new RegExp(String.raw`^(?:${SIGN}\s?${NUMBER}|${NUMBER}\s?${SIGN})(?:\s?\/\s?\p{L}{1,8})?(?=$|\s*[,;–—]|\s+-\s)`, "u");
const EMPHASIS = /(?<![\p{L}\d])(\*\*|\*|`)(?=\S)([^*`]*[^\s*`])\1(?![\p{L}\d])/gu;
const STILL_FORMATTED = /\]\(|https?:\/\/|<[a-z/]|!\[|[`*]|~~|\$\$|(?:^|\s)_\S|&#?\w+;/i;
const SOURCES = /^[\s#*_>]*(?:sources?|references?|citations?|quellen?|fuentes?|fontes?|fonti|nguồn|источники?|джерел[ао]|źródł[ao]|kaynak(?:lar|ça)?|出典|参考|來源|来源|출처|참고|स्रोत)[\s\p{L}]{0,20}[:：]?[\s*_]*$/iu;
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/g;
const LONGEST = { title: 56, price: 12, note: 72 };

const roomOf = (text: string) => text.length + (text.match(WIDE)?.length ?? 0);

function plainWords(text: string, longest: number): string | null {
  const hasCodeWithBackslash = text.includes("`") && text.includes("\\");
  if (hasCodeWithBackslash) return null;
  const plain = text.replace(EMPHASIS, "$2").replace(/\\([[\]()*_`\\])/g, "$1").trim();
  return STILL_FORMATTED.test(plain) || roomOf(plain) > longest ? null : plain;
}

function readItem(line: string, index: number): Link | null {
  const found = ITEM.exec(line.trimEnd());
  if (!found) return null;
  const [, bold, name, url, after] = found as unknown as [string, string | undefined, string, string, string];
  if (bold && !after.startsWith(bold)) return null;
  const isWrittenPlainly = !/\\|&#?\w+;/.test(url);
  if (!isWrittenPlainly || !URL.canParse(url) || isPersonalLink(new URL(url)) || parsePullRequestUrl(url)) return null;
  const title = plainWords(name, LONGEST.title), rest = after.slice(bold?.length ?? 0).trimEnd();
  const said = rest.replace(BETWEEN, "");
  if (!title || (said && said === rest)) return null;
  const priceSaid = PRICE.exec(said)?.[0] ?? "", price = priceSaid.length <= LONGEST.price ? priceSaid : "";
  const note = plainWords(price ? said.slice(price.length).replace(BETWEEN, "") : said, LONGEST.note);
  if (note === null) return null;
  return { id: String(index), url, written: { title, ...(price ? { price } : {}) }, ...(note ? { note } : {}) };
}

function isInsideAList(lines: readonly string[]): boolean {
  let above = lines.length - 1;
  while (above >= 0 && !lines[above]!.trim()) above--;
  if (above >= 0 && /^\s/.test(lines[above]!)) return true;
  for (; lines[above]?.trim(); above--) if (LIST_OR_QUOTE.test(lines[above]!)) return true;
  return false;
}

export function linkListAt(lines: readonly string[], index: number, textAbove: string): { end: number; links: Link[] } | null {
  if (!BULLET.test(lines[index]!)) return null;
  const linesAbove = [...textAbove.split("\n"), ...lines.slice(0, index)];
  if (isInsideAList(linesAbove)) return null;
  const links: Link[] = [];
  let end = index, at = index;
  for (; at < lines.length; at++) {
    const line = lines[at]!;
    if (!line.trim()) continue;
    if (!BULLET.test(line)) {
      const belongsToTheItemAbove = /^\s/.test(line) || lines[at - 1]!.trim() !== "";
      if (belongsToTheItemAbove) return null;
      break;
    }
    const link = readItem(line, links.length);
    if (!link) return null;
    links.push(link);
    end = at + 1;
  }
  const above = linesAbove.findLast((line) => line.trim());
  return above && SOURCES.test(above) ? null : { end, links };
}
