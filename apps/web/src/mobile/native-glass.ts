import type { RefObject } from "react";
import type { SlidePath } from "./NavStack";
import type { MobilePlatform } from "./platform";

const parsed = new Map<string, Rgba | null>();
let swatch: CanvasRenderingContext2D | null | undefined;
type Rgba = { r: number; g: number; b: number; a: number };

function rgba(value: string): Rgba | null {
  const color = value.trim();
  if (!color || color === "transparent") return null;
  if (/^#[0-9a-f]{6}$/i.test(color)) { const n = parseInt(color.slice(1), 16); return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 }; }
  const known = parsed.get(color);
  if (known !== undefined) return known;
  let out: Rgba | null = null;
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(color);
  if (rgb) {
    out = { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: rgb[4] === undefined ? 1 : Number(rgb[4]) / (rgb[5] ? 100 : 1) };
  } else {
    // oklab(), color-mix() and the rest: let the canvas resolve it to a pixel
    if (swatch === undefined) {
      try { swatch = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); } catch { swatch = null; }
    }
    if (swatch) {
      swatch.clearRect(0, 0, 1, 1);
      swatch.fillStyle = "#000";
      swatch.fillStyle = color;
      swatch.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = swatch.getImageData(0, 0, 1, 1).data;
      out = { r: r!, g: g!, b: b!, a: a! / 255 };
    }
  }
  if (parsed.size > 64) parsed.clear();
  parsed.set(color, out);
  return out;
}

const byte = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");

export function cssHex(value: string): string | null {
  const c = rgba(value);
  return c && c.a >= 0.5 ? `#${byte(c.r)}${byte(c.g)}${byte(c.b)}` : null;
}

const noSlide = (_path: SlidePath | null) => {};

export function useNativeGlass(_platform: MobilePlatform, _rootRef: RefObject<HTMLElement | null>, _chatOpen: boolean): (path: SlidePath | null) => void {
  return noSlide;
}
