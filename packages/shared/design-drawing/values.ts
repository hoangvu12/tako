import type { DESIGN_PROPERTIES, DesignProperty } from "../design/properties.ts";

type ValueOf<Kind> =
  Kind extends "size" ? number | "auto" | `${number}%`
  : Kind extends "length" | "number" ? number
  : Kind extends "lengths" ? number | string
  : Kind extends readonly (infer Word)[] ? Word
  : string;

export type DesignValues = { -readonly [Property in DesignProperty]?: ValueOf<(typeof DESIGN_PROPERTIES)[Property]> };

export function sides(value: number | string): { top: number; right: number; bottom: number; left: number } {
  const [top = 0, right = top, bottom = top, left = right] = String(value).split(" ").map(parseFloat);
  return { top, right, bottom, left };
}
