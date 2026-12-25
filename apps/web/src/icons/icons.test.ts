import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { ICONS } from "../components/Icon";
import { WIDGET_ICONS } from "../components/widget/widget-icons";
import * as glyphs from "./index";

const SHAPE = /<(path|circle|rect|ellipse)\b[^>]*>/g;

function drawn(html: string): boolean {
  const shapes = html.match(SHAPE) ?? [];
  return shapes.some((tag) => !tag.startsWith("<path") || / d="[^"]{8,}"/.test(tag));
}

describe("icon set", () => {
  const exported = glyphs as unknown as Record<string, glyphs.GlyphIcon>;

  it("draws every named and widget icon, outline and filled", () => {
    for (const [name, Glyph] of [...Object.entries(ICONS), ...Object.entries(WIDGET_ICONS)]) {
      for (const fill of [undefined, "currentColor"]) {
        const html = renderToStaticMarkup(createElement(Glyph, { size: 20, fill }));
        expect(drawn(html), `${name} ${fill ?? "outline"}`).toBe(true);
        expect(html, name).toContain('aria-hidden="true"');
      }
    }
  });

  it("draws every icon, without page-global ids, which collide between copies of an icon", () => {
    for (const [name, Glyph] of Object.entries(exported)) {
      if (typeof Glyph !== "function") continue;
      for (const fill of [undefined, "currentColor"]) {
        const html = renderToStaticMarkup(createElement(Glyph, { fill }));
        expect(drawn(html), `${name} draws nothing`).toBe(true);
        expect(html, name).not.toMatch(/ id="/);
      }
    }
  });
});
