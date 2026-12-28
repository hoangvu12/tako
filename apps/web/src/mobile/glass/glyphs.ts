import type { GlassGlyphs, GlassGlyph } from "./bridge";

export function applyGlassGlyphs(html: HTMLElement, glyphs: GlassGlyphs): boolean {
  const entries = Object.entries(glyphs).filter((entry): entry is [string, GlassGlyph] =>
    Boolean(entry[1] && typeof entry[1].data === "string" && entry[1].data.startsWith("data:image/png;base64,") && entry[1].w > 0 && entry[1].h > 0));
  if (entries.length === 0) return false;
  for (const [key, glyph] of entries) {
    html.style.setProperty(`--native-glyph-${key}`, `url("${glyph.data}")`);
    html.style.setProperty(`--native-glyph-${key}-w`, `${glyph.w}px`);
    html.style.setProperty(`--native-glyph-${key}-h`, `${glyph.h}px`);
  }
  html.dataset.nativeGlyphs = entries.map(([key]) => key).join(" ");
  return true;
}
