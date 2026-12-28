import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
import { describe, expect, it } from "vite-plus/test";
import { contrastRatio, mixSrgb, toneForSurface } from "./color-contrast";
import { TAKO_COLORS, TAKO_COLOR_NAMES } from "./mascot";
import { SKIN_IDS } from "./skins";

const styles = (file: string) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", file), "utf8");
const css = styles("styles.css");
const tokens = styles("styles/tokens.css");

function declarations(body: string): Record<string, string> {
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

function skin(id: string): Record<string, string> {
  const theme = declarations(tokens.match(/@theme\s*\{([^}]*)\}/)?.[1] ?? "");
  const blocks = [...tokens.matchAll(new RegExp(`\\[data-skin="${id}"\\]\\s*\\{([^}]*)\\}`, "g"))];
  return blocks.reduce((acc, match) => ({ ...acc, ...declarations(match[1] ?? "") }), theme);
}

describe("chat text", () => {
  it("applies chat colors outside window drag controls", async () => {
    const window = new Window();
    try {
      const sheet = new window.CSSStyleSheet();
      sheet.replaceSync(css);
      const selectors = Array.from(sheet.cssRules).flatMap((rule) => "selectorText" in rule ? [rule.selectorText] : []);
      expect(selectors).toContain('.bot-identity[data-bot-color="blue"]');
      expect(selectors).toContain(".user-bubble-colored .mention-highlight");
    } finally {
      await window.happyDOM.close();
    }
  });

  it.each(SKIN_IDS.flatMap((id) => TAKO_COLOR_NAMES.map((color) => [id, color] as const)))(
    "gives %s × %s a name color that clears 4.5:1 on the thread",
    (id, color) => {
      const tokens = skin(id);
      const ink = tokens[`--identity-${color}`];
      const app = tokens["--color-app"];
      expect(ink, id).toBe(toneForSurface(TAKO_COLORS[color], app!));
      expect(contrastRatio(ink!, app!)).toBeGreaterThanOrEqual(4.5);
      const highlight = mixSrgb("#ffffff", ink!, 0.18);
      const shadow = mixSrgb("#000000", ink!, 0.18);
      expect(contrastRatio(highlight, app!)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(shadow, app!)).toBeGreaterThanOrEqual(3);
    },
  );
});
