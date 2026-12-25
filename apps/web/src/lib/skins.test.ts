import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { SKINS, SKIN_IDS, SKIN_SCHEME } from "./skins";

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../styles.css"),
  "utf8",
);

const blocks = new Set(
  [...css.matchAll(/\[data-skin="([a-z-]+)"\]/g)].map(([, id]) => id),
);

describe("skins", () => {
  it("gives every registered skin a stylesheet block", () => {
    for (const id of SKIN_IDS) expect(blocks).toContain(id);
  });

  it("registers every stylesheet block", () => {
    for (const id of blocks) expect(SKIN_IDS).toContain(id as (typeof SKIN_IDS)[number]);
  });

  it("defines the same tokens in every skin", () => {
    const tokensOf = (id: string) => {
      const body = css.match(new RegExp(`\\[data-skin="${id}"\\]\\s*\\{([^}]*)\\}`))?.[1] ?? "";
      return new Set([...body.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name));
    };
    const reference = tokensOf("midnight");
    expect(reference.size).toBeGreaterThan(15);
    expect(reference).toContain("--color-composer-ring");
    for (const id of SKIN_IDS) {
      expect([...reference].filter((t) => !tokensOf(id).has(t))).toEqual([]);
    }
  });

  it("selects a code-only light or dark palette in every nearest skin", () => {
    for (const id of SKIN_IDS) {
      const body = css.match(new RegExp(`\\[data-skin="${id}"\\]\\s*\\{([^}]*)\\}`))?.[1] ?? "";
      expect(body).toContain(`--code-color-scheme: ${SKIN_SCHEME[id]};`);
    }
    expect(css).toMatch(/\.chat-md \.shiki\s*\{\s*color-scheme:\s*var\(--code-color-scheme\);\s*\}/);
  });

  it("keys a rule for every dark skin off the root's data-scheme, never off a list of them", () => {
    const dark = SKIN_IDS.filter((id) => SKIN_SCHEME[id] === "dark");
    const src = join(dirname(fileURLToPath(import.meta.url)), "..");
    const listed = (readdirSync(src, { recursive: true }) as string[])
      .filter((file) => file.endsWith(".css"))
      .flatMap((file) => [...readFileSync(join(src, file), "utf8").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(([, selector]) => dark.every((id) => selector.includes(`[data-skin="${id}"]`)))
        .map(([, , body]) => `${file}: ${body.trim().split("\n")[0]}`));
    // the menu's tokens sit on the skin's own element, wherever in the page it is, which the root's scheme cannot say
    expect(listed).toEqual(["styles.css: --radius-menu: 12px;"]);
  });

  it("describes each skin exactly once", () => {
    expect(SKINS.map((s) => s.id).sort()).toEqual([...SKIN_IDS].sort());
  });
});
