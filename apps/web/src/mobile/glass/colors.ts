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

export function cssColor(value: string): string | null {
  const c = rgba(value);
  if (!c || c.a < 0.01) return null;
  const hex = `#${byte(c.r)}${byte(c.g)}${byte(c.b)}`;
  return c.a > 0.995 ? hex : hex + byte(c.a * 255);
}

export function darkGround(hex: string | null): boolean | null {
  if (!hex) return null;
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255) < 0.4;
}

export function restingColors(el: HTMLElement): { fill?: string; ink?: string } {
  const style = getComputedStyle(el);
  let fill = style.backgroundColor;
  let ink = style.color;
  for (const animation of el.getAnimations?.() ?? []) {
    const frames = animation.effect instanceof KeyframeEffect ? animation.effect.getKeyframes() : [];
    const end = frames[frames.length - 1] as Record<string, unknown> | undefined;
    if (typeof end?.backgroundColor === "string") fill = end.backgroundColor;
    if (typeof end?.color === "string") ink = end.color;
  }
  return { fill: cssColor(fill) ?? undefined, ink: cssColor(ink) ?? undefined };
}
