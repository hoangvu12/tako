import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vite-plus/test";

const require = createRequire(import.meta.url);
const { SKIN_CHROME, isKnownSkin, skinIsLight } = require("./skin-overlay.cjs");

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "../web/src/styles/tokens.css"), "utf8");
const skinIds = readFileSync(join(here, "../web/src/lib/skins.ts"), "utf8");

function cssToken(skin, name) {
  const block = css.match(new RegExp(`\\[data-skin="${skin}"\\]\\s*\\{([^}]*)\\}`))?.[1] ?? "";
  return block.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]+)`))?.[1]?.toLowerCase() ?? null;
}

describe("skin overlay chrome", () => {
  it("covers exactly the skins the renderer ships", () => {
    // SKIN_IDS (apps/web/src/lib/skins.ts) is the source of truth: a skin without a chrome entry keeps the previous caption colour.
    const registered = [...skinIds.matchAll(/"([a-z-]+)"/g)]
      .map(([, id]) => id)
      .filter((id) => css.includes(`[data-skin="${id}"]`));
    expect(new Set(registered)).toEqual(new Set(Object.keys(SKIN_CHROME)));
  });

  it("matches each skin's --color-app (the header strip is bg-app)", () => {
    for (const [skin, chrome] of Object.entries(SKIN_CHROME)) {
      expect(chrome.color.toLowerCase()).toBe(cssToken(skin, "--color-app"));
    }
  });

  it("tells light skins from dark ones as the renderer's --code-color-scheme does", () => {
    for (const skin of Object.keys(SKIN_CHROME)) {
      const scheme = css.match(new RegExp(`\\[data-skin="${skin}"\\]\\s*\\{[^}]*--code-color-scheme:\\s*(light|dark)`))?.[1];
      expect(skinIsLight(skin) ? "light" : "dark", skin).toBe(scheme);
    }
  });

  it("knows only the skins it lists", () => {
    expect(isKnownSkin("midnight")).toBe(true);
    expect(isKnownSkin("does-not-exist")).toBe(false);
    expect(isKnownSkin(undefined)).toBe(false);
    expect(isKnownSkin(42)).toBe(false);
  });
});
