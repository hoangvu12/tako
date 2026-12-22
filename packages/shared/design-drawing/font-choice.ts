import type { Design, DesignNode } from "../design/design.ts";
import coverage from "./font-coverage.json" with { type: "json" };
import { BUNDLED_FONTS, DEFAULT_FONT, DEFAULT_FONTS } from "./fonts.ts";
import { lettersOf, wordsAsDrawn, type Letters } from "./letters.ts";

type UnicodeRange = string;

export interface FontSheet {
  version: string;
  weights: "variable" | number[];
  styles: Letters["fontStyle"][];
  slices: Record<string, UnicodeRange>;
}

export type SheetOf = (family: string) => FontSheet | undefined;

type Ranges = Array<[first: number, last: number]>;

const BUNDLED_FAMILIES = new Map(Object.entries({
  Inter: ["inter", "inter-italic"],
  Geist: Object.keys(BUNDLED_FONTS).filter((name) => name.startsWith("geist-") && !name.startsWith("geist-mono-")),
  "Geist Mono": Object.keys(BUNDLED_FONTS).filter((name) => name.startsWith("geist-mono-")),
}));
const filesOfFamily = (family: string, style: Letters["fontStyle"]) =>
  BUNDLED_FAMILIES.get(family)?.filter((name) => name.endsWith("-italic") === (style === "italic"));

/** Noto Sans Math has Arabic letters as well, which it doesn't join. */
const AFTER_SCRIPT_FONTS = ["math", "symbols-2", "symbols"];
const SCRIPT_FONTS: ReadonlyArray<[letters: RegExp, family: string]> = [
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, "Noto Sans JP"],
  [/\p{Script=Hangul}/u, "Noto Sans KR"],
  [/\p{Script=Bopomofo}/u, "Noto Sans TC"],
  [/[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u, "Noto Sans SC"],
  [/\p{Script=Han}/u, "Noto Sans TC"],
  [/\p{Script=Han}/u, "Noto Sans JP"],
  ...["Arabic", "Hebrew", "Thai", "Devanagari", "Bengali", "Gurmukhi", "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam", "Sinhala",
    "Lao", "Khmer", "Myanmar", "Georgian", "Armenian", "Ethiopic"].map((script): [RegExp, string] => [new RegExp(`\\p{Script=${script}}`, "u"), `Noto Sans ${script}`]),
  [/\p{Script=Tibetan}/u, "Noto Serif Tibetan"],
];

const UNSEEN = /[\p{Cc}\p{Default_Ignorable_Code_Point}]/u;
const AS_EMOJI = "\uFE0F";
const BASIC_LATIN = /[ -~]/g, FOR_BASIC_LATIN = " ";

export const fontId = (family: string): string => family.toLowerCase().replaceAll(" ", "-");

const rangesIn = (text: string): Ranges => text.split(",").map((part) => {
  const [first, last = first] = part.replace("U+", "").split("-").map((hex) => parseInt(hex, 16)) as [number, number?];
  return [first, last!];
});

const bundledRanges = new Map(Object.entries(coverage).map(([name, text]) => [name, rangesIn(text)]));
const isIn = (ranges: Ranges, char: string) => {
  const code = char.codePointAt(0)!;
  return ranges.some(([first, last]) => code >= first && code <= last);
};

const readSheets = new WeakMap<FontSheet, Array<[slice: string, ranges: Ranges]>>();
/** CSS takes the last of the slices that have a letter. */
function slicesOf(sheet: FontSheet) {
  const slices = readSheets.get(sheet) ?? Object.entries(sheet.slices).map(([slice, text]): [string, Ranges] => [slice, rangesIn(text)]).reverse();
  readSheets.set(sheet, slices);
  return slices;
}

function weightCssPicks(weights: readonly number[], wanted: number): number {
  const [lighter, heavier] = [weights.filter((weight) => weight <= wanted).toSorted((a, b) => b - a), weights.filter((weight) => weight >= wanted).toSorted((a, b) => a - b)];
  if (wanted >= 400 && wanted <= 500) return heavier.find((weight) => weight <= 500) ?? lighter[0] ?? heavier[0]!;
  return (wanted < 400 ? lighter[0] ?? heavier[0] : heavier[0] ?? lighter[0])!;
}

interface Choice { fonts: string; unread?: string }

const lettersToLookUp = (text: string) => [...new Set([FOR_BASIC_LATIN, ...text.replace(BASIC_LATIN, "")])].join("");

function choose({ fontFamily: family, fontWeight: weight, fontStyle: style }: Letters, letters: string, sheetOf: SheetOf): Choice {
  const entries: string[] = [];
  let left = [...letters].filter((char) => !UNSEEN.test(char));

  function takeFrom(web: string): string[] | null {
    const sheet = sheetOf(web);
    if (!sheet) return null;
    const found = left.map((char) => slicesOf(sheet).find(([, ranges]) => isIn(ranges, char))?.[0]);
    const slices = new Set(found.filter((slice) => slice !== undefined));
    const drawnWeight = sheet.weights === "variable" ? "wght" : weightCssPicks(sheet.weights, weight), drawnStyle = sheet.styles.includes(style) ? style : sheet.styles[0]!;
    if (slices.size) entries.push(`${fontId(web)}_${sheet.version}_${drawnWeight}-${drawnStyle}:${[...slices].join(",")}`);
    const taken = left.filter((_, i) => found[i] !== undefined);
    left = left.filter((_, i) => found[i] === undefined);
    return taken;
  }

  function takeBundled(name: string, unsure: readonly string[] = []): void {
    const ranges = bundledRanges.get(name)!;
    if (![...left, ...unsure].some((char) => isIn(ranges, char)) && !(name === "emoji" && letters.includes(AS_EMOJI))) return;
    if (!entries.includes(name)) entries.push(name);
    left = left.filter((char) => !isIn(ranges, char));
  }

  const own = filesOfFamily(family, style);
  own?.forEach((name) => takeBundled(name));
  const taken = own ? [] : takeFrom(family);
  if (!taken) return { fonts: DEFAULT_FONTS, unread: family };
  // A web font says which letters it may have, not which it has.
  let unsure = taken.filter((char) => char !== FOR_BASIC_LATIN);
  const takeEach = (names: readonly string[]) => names.forEach((name) => {
    takeBundled(name, unsure);
    unsure = unsure.filter((char) => !isIn(bundledRanges.get(name)!, char));
  });
  takeEach([...filesOfFamily(DEFAULT_FONT, style)!, "emoji"]);
  for (const [ofScript, script] of SCRIPT_FONTS) {
    if (!left.some((char) => ofScript.test(char))) continue;
    if (!takeFrom(script)) return { fonts: entries.join(" "), unread: script };
  }
  takeEach(AFTER_SCRIPT_FONTS);
  return { fonts: entries.join(" ") };
}

export function chooseFonts(design: Design, sheetOf: SheetOf): { changed: string[]; unread: string[] } {
  const chosen = new Map<string, Choice>();
  const unread = new Set<string>(), changed: string[] = [];

  function choiceFor(look: Letters, words: string): Choice {
    const letters = lettersToLookUp(words), key = JSON.stringify([look.fontFamily, look.fontWeight, look.fontStyle, letters]);
    const choice = chosen.get(key) ?? choose(look, letters, sheetOf);
    chosen.set(key, choice);
    return choice;
  }

  function setFonts(id: string, choice: Choice | undefined): void {
    if (choice?.unread) unread.add(choice.unread);
    const { fonts: before, ...rest } = design.nodes[id]!;
    const fonts = choice?.fonts === DEFAULT_FONTS ? undefined : choice?.fonts;
    if (fonts === before) return;
    design.nodes[id] = { ...rest, ...(fonts ? { fonts } : {}) } as DesignNode;
    changed.push(id);
  }

  /** Letters are in the innermost texts. The outermost one's own font is as high as its lines are at least. */
  function chooseIn(id: string, around?: Letters): void {
    const node = design.nodes[id]!, look = lettersOf(node, around);
    const words = node.children ? "" : wordsAsDrawn(node, look);
    setFonts(id, node.children && around ? undefined : choiceFor(look, words));
    node.children?.forEach((child) => chooseIn(child, look));
  }

  const texts = Object.values(design.nodes).filter(({ type }) => type === "text");
  const inner = new Set(texts.flatMap(({ children = [] }) => children));
  for (const { id } of texts) if (!inner.has(id)) chooseIn(id);
  return { changed, unread: [...unread] };
}
