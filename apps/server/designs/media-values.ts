import type { MediaValueKind } from "../../../packages/shared/design/media-properties.ts";
import { layerOf } from "../../../packages/shared/design-drawing/files.ts";
import { cssColor } from "./color.ts";
import { iconNamed, iconsLike } from "./icons.ts";
import { isKept, isKeptImage } from "./kept-files.ts";
import { withNumbersApart } from "./svg-path.ts";
import { familiesLike, firstKnownFamily } from "./web-fonts.ts";

export interface BlockImages {
  folder: string;
  copies: Readonly<Record<string, string>>;
  uncopied: Set<string>;
}

const LENGTH = /^(-?(?:\d+\.?\d*|\.\d+))(px|%)?$/;
const URL_CALL = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]+))\s*\)$/s;
const NUMBERS = /^\s*-?[\d.]+(?:[\s,]+-?[\d.]+){3}\s*$/;
const SIDES = new Map([["left", "0%"], ["top", "0%"], ["center", "50%"], ["right", "100%"], ["bottom", "100%"]]);
const FOR_HEIGHT = new Set(["top", "bottom"]), FOR_WIDTH = new Set(["left", "right"]);

function length(word: string): string | null {
  const match = LENGTH.exec(word);
  return match && (match[2] || Number(match[1]) === 0) ? `${Number(match[1])}${match[2] ?? "px"}` : null;
}

const words = (value: unknown) => (typeof value === "number" ? `${value}px` : String(value)).trim().toLowerCase().split(/\s+/);

function spot(value: unknown): string | null {
  const given = words(value);
  const [first, second = "center"] = given;
  const [x, y] = FOR_HEIGHT.has(first!) || FOR_WIDTH.has(second) ? [second, first!] : [first!, second];
  if (given.length > 2 || FOR_HEIGHT.has(x) || FOR_WIDTH.has(y)) return null;
  const [across, down] = [x, y].map((word) => SIDES.get(word) ?? length(word));
  return across && down ? `${across} ${down}` : null;
}

function coverage(value: unknown): string | null {
  const given = words(value);
  if (given.length === 1 && ["cover", "contain"].includes(given[0]!)) return given[0]!;
  const [across, down = "auto"] = given.map((word) => (word === "auto" ? word : word.startsWith("-") ? null : length(word)));
  return given.length < 3 && across && down ? `${across} ${down}` : null;
}

function copyOf(address: string, { folder, copies, uncopied }: BlockImages): string | null {
  if (isKeptImage(address)) return isKept(folder, address) ? address : null;
  if (!address) return null;
  if (!copies[address]) uncopied.add(address);
  return copies[address] ?? address;
}

function layer(value: string, images: BlockImages): string | null {
  const match = URL_CALL.exec(value.trim());
  const copy = match && copyOf(match[1] ?? match[2] ?? match[3]!, images);
  return copy ? layerOf(copy) : null;
}

function viewBox(value: string): string | null {
  const numbers = NUMBERS.test(value) ? value.trim().split(/[\s,]+/).map(Number) : [];
  return numbers.length === 4 && numbers.every(Number.isFinite) && numbers[2]! > 0 && numbers[3]! > 0 ? numbers.join(" ") : null;
}

export function mediaValue(kind: MediaValueKind, value: unknown, images: BlockImages): string | null {
  if (kind === "spot") return spot(value);
  if (kind === "coverage") return coverage(value);
  if (typeof value !== "string") return null;
  switch (kind) {
    case "image": return copyOf(URL_CALL.test(value.trim()) ? "" : value.trim(), images);
    case "imageLayer": return layer(value, images);
    case "icon": return iconNamed(value)?.name ?? null;
    case "outline": return withNumbersApart(value);
    case "viewBox": return viewBox(value);
    case "paint": return value.trim().toLowerCase() === "none" ? "none" : cssColor(value);
    case "font": return firstKnownFamily(value);
  }
}

const closest = (names: readonly string[]) => (names.length ? ` Close to it: ${names.map((name) => JSON.stringify(name)).join(", ")}.` : "");

export function mediaHint(kind: MediaValueKind, value: unknown): string {
  if (typeof value !== "string") return "";
  if (kind === "icon") return closest(iconsLike(value));
  if (kind === "font") return closest(familiesLike(value));
  if (kind === "imageLayer" && value.includes("gradient(")) return " A gradient goes in background.";
  if (kind === "image" && isKeptImage(value.trim())) return " The server has no image with that name.";
  return "";
}
