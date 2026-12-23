export type Percent = `${number}%`;
export type Length = number | Percent;
export type LengthOrAuto = Length | "auto";

export interface LengthRules { percent?: boolean; auto?: boolean; negative?: boolean }

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const PIXELS_PER = new Map([["px", 1], ["rem", 16]]);

export function numberIn(text: string): number | null {
  return NUMBER.test(text) && Number.isFinite(Number(text)) ? Number(text) : null;
}

export function pixelsIn(text: string): number | null {
  const unit = /[a-z]*$/.exec(text)![0];
  const amount = numberIn(text.slice(0, text.length - unit.length)), pixels = PIXELS_PER.get(unit || "px");
  return amount === null || pixels === undefined ? null : amount * pixels;
}

export function lengthIn(text: string, { percent, auto, negative }: LengthRules = {}): LengthOrAuto | null {
  if (text === "auto") return auto ? "auto" : null;
  const share = text.endsWith("%") ? numberIn(text.slice(0, -1)) : null;
  const amount = share ?? pixelsIn(text);
  if (amount === null || (amount < 0 && !negative) || (share !== null && !percent)) return null;
  return share === null ? amount : `${share}%`;
}

export const lengthText = (length: LengthOrAuto): string => (typeof length === "number" ? `${length}px` : length);

export const pixelsOf = (length: Length, whole: number): number => (typeof length === "number" ? length : (parseFloat(length) / 100) * whole);

export function split(text: string, separator: "," | "/" | " "): string[] {
  const parts = [""];
  let depth = 0;
  for (const letter of text.trim().replace(/\s+/g, " ")) {
    if (letter === "(") depth += 1;
    if (letter === ")") depth -= 1;
    if (letter === separator && depth === 0) parts.push("");
    else parts[parts.length - 1] += letter;
  }
  return parts.map((part) => part.trim()).filter((part, _, { length }) => part || length === 1 || separator !== " ");
}

export interface Call { name: string; args: string[] }

export function callIn(text: string): Call | null {
  const match = /^([a-z][a-zA-Z-]*)\((.*)\)$/s.exec(text.trim());
  return match && { name: match[1]!, args: split(match[2]!, ",") };
}

export function all<Item>(items: ReadonlyArray<Item | null>): Item[] | null {
  return items.includes(null) ? null : (items as Item[]);
}

export function four<Item>([a, b = a, c = a, d = b]: readonly Item[]): [Item, Item, Item, Item] {
  return [a!, b!, c!, d!];
}

export function lengthsIn(text: string, most: number, rules: LengthRules): LengthOrAuto[] | null {
  const parts = split(text, " ");
  return parts.length > most ? null : all(parts.map((part) => lengthIn(part, rules)));
}

export function lengthsText(lengths: readonly LengthOrAuto[]): number | string {
  const last = lengths.at(-1)!;
  const opposite = lengths[Math.max(0, lengths.length - 3)];
  if (lengths.length > 1 && last === opposite) return lengthsText(lengths.slice(0, -1));
  return lengths.length === 1 && typeof last === "number" ? last : lengths.map(lengthText).join(" ");
}

export function ratioIn(text: string): number {
  const [across, down = 1] = split(text, "/").map(Number);
  return across! / down;
}
