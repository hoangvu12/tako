import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vite-plus/test";
import { sourceFiles } from "@/testing/source-files";

// Tailwind v4 wraps every hover:/group-hover: rule in @media (hover: hover), so on a touch screen a hover-revealed
// control never shows: each needs a touch: counterpart and a keyboard-focus reveal.

const here = dirname(fileURLToPath(import.meta.url));
const srcRoot = join(here, "..");
const stylesPath = join(srcRoot, "styles.css");
const styles = readFileSync(stylesPath, "utf8");

const notActions: Array<{ file: string; snippet: string; why: string }> = [
  { file: "components/organisms/sidebar/SidebarArchived.tsx", snippet: "shrink-0 opacity-60 transition-opacity", why: "an archived bot's avatar, dimmed until hovered; the whole row is the tap target and already visible" },
  { file: "components/organisms/sidebar/SidebarArchived.tsx", snippet: "gap-px opacity-60 transition-opacity", why: "an archived bot's name and preview, dimmed until hovered; the whole row is the tap target and already visible" },
  { file: "components/organisms/composer/ComposerResizeEdge.tsx", snippet: "group-hover/edge:opacity-100", why: "aria-hidden grip hint on the composer's resize strip; the strip is the drag target and the arrow keys work on it, and the hint shows while it is dragged or focused" },
  { file: "components/organisms/found-cards/frame/Strip.tsx", snippet: "group-hover/strip:opacity-100", why: "a strip's arrow is a mouse aid; on touch the strip scrolls under the finger and the arrow is hidden" },
  { file: "components/organisms/found-cards/frame/Strip.tsx", snippet: "group-hover/strip:opacity-40", why: "the same arrow at the end of its strip, dimmed while the pointer stays on it; hidden on touch" },
  { file: "components/organisms/bot-panel/PanelHero.tsx", snippet: "touch:hidden", why: "the pencil in the middle of a bot's picture is for the mouse; on touch a mark at the picture's corner always shows it" },
  { file: "components/organisms/library/ThingMenu.tsx", snippet: "touch:hidden", why: "a thing's … button is for the mouse; on touch it is hidden and pressing and holding the thing opens the same menu" },
  { file: "components/organisms/library/ThingRow.tsx", snippet: "group-hover:opacity-0", why: "a row's date, which makes room for the … button under the mouse; on touch there is no button and the date stays" },
  { file: "components/organisms/library/LinkCard.tsx", snippet: "group-hover:opacity-0", why: "a link's date, which makes room for the … button under the mouse; on touch there is no button and the date stays" },
];

type Literal = { file: string; line: number; text: string };

function classLiterals(): Literal[] {
  const found: Literal[] = [];
  for (const path of sourceFiles(srcRoot)) {
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(/"([^"\n]*)"|`([^`]*)`/g)) {
      const text = match[1] ?? match[2] ?? "";
      if (!/group-hover(?:\/[\w-]+)?:/.test(text)) continue;
      found.push({
        file: relative(srcRoot, path).split("\\").join("/"),
        line: source.slice(0, match.index).split("\n").length,
        text,
      });
    }
  }
  return found;
}

const revealUtility = /group-hover(?:\/[\w-]+)?:(opacity-\d+|pointer-events-auto|pr-\[[^\]]+\])/g;

function missingTouchCounterparts(literal: Literal): string[] {
  const tokens = literal.text.split(/\s+/);
  const missing: string[] = [];
  for (const [, utility] of literal.text.matchAll(revealUtility)) {
    const has =
      utility === "opacity-0"
        ? tokens.includes("touch:opacity-0")
        : utility.startsWith("opacity-")
          ? tokens.some((token) => /^touch:opacity-(?:[1-9]\d*)$/.test(token))
          : tokens.includes(`touch:${utility}`);
    if (!has) missing.push(utility);
  }
  return missing;
}

function revealsOnFocus(text: string): boolean {
  return /(^|\s)(focus-visible|focus-within|has-focus-visible|group-focus-(?:visible|within)(?:\/[\w-]+)?):opacity-100(\s|$)/.test(text);
}

function isNotAction(literal: Literal): boolean {
  return notActions.some((entry) => entry.file === literal.file && literal.text.includes(entry.snippet));
}

describe("hover-only actions on touch screens", () => {
  it("compiles touch: utilities inside the no-hover media query and leaves hover gated to mice", async () => {
    const tailwindRoot = dirname(fileURLToPath(import.meta.resolve("tailwindcss/package.json")));
    const compiler = await compile(styles, {
      base: srcRoot,
      loadStylesheet: async (id, base) => {
        const path = id === "tailwindcss" ? join(tailwindRoot, "index.css") : id.startsWith("tailwindcss/")
          ? join(tailwindRoot, id.slice("tailwindcss/".length))
          : id.startsWith(".") ? join(base, id) : fileURLToPath(import.meta.resolve(id));
        return { path, base: dirname(path), content: readFileSync(path, "utf8") };
      },
    });
    const css = compiler.build(["touch:opacity-100", "group-hover:opacity-100"]);
    // One media query holding both conditions: a comma in the shorthand variant would be read as a selector list.
    expect(css).toMatch(/@media \(hover: none\), \(pointer: coarse\) \{\s*\.touch\\:opacity-100 \{\s*opacity: 100%;/);
    expect(css).toMatch(/@media \(hover: hover\) \{\s*\.group-hover\\:opacity-100:is\(:where\(\.group\):hover \*\)/);
  });

  it("finds the hover-revealed controls it guards", () => {
    const literals = classLiterals().filter((literal) => !isNotAction(literal));
    expect(literals.length).toBeGreaterThanOrEqual(19);
  });

  it("gives every hover-revealed action a touch fallback", () => {
    const offenders = classLiterals()
      .filter((literal) => !isNotAction(literal))
      .flatMap((literal) => {
        const missing = missingTouchCounterparts(literal);
        return missing.length ? [`${literal.file}:${literal.line} needs touch:${missing.join(", touch:")}`] : [];
      });
    expect(offenders).toEqual([]);
  });

  it("reveals every hover-revealed action on keyboard focus", () => {
    const offenders = classLiterals()
      .filter((literal) => !isNotAction(literal) && /group-hover(?:\/[\w-]+)?:opacity-100/.test(literal.text))
      .filter((literal) => !revealsOnFocus(literal.text))
      .map((literal) => `${literal.file}:${literal.line}`);
    expect(offenders).toEqual([]);
  });

  it("keeps the not-an-action list current", () => {
    const literals = classLiterals();
    const stale = notActions.filter(
      (entry) => !literals.some((literal) => literal.file === entry.file && literal.text.includes(entry.snippet)),
    );
    expect(stale).toEqual([]);
  });
});
