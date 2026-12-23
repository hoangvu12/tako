import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

const source = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

function expectDirAuto(file: string, marker: string) {
  const text = source(file);
  const at = text.indexOf(marker);
  expect(at, `${file} missing ${marker}`).toBeGreaterThan(-1);
  const window = text.slice(Math.max(0, at - 280), at + marker.length);
  expect(window, `${file} near ${marker}`).toContain('dir="auto"');
}

describe("chat text follows the writer's direction", () => {
  it("sets dir=auto on the chat inputs and previews that were still forced ltr", () => {
    expectDirAuto("BubbleEditor.tsx", "value={draft}");
    expectDirAuto("AskCard.tsx", "value={value}");
    expectDirAuto("ChatFindBar.tsx", "value={query}");
    expectDirAuto("SearchResults.tsx", "line-clamp-2");

    expect(source("ChatPinnedBanner.tsx")).toContain('dir="auto" className="truncate text-[13px] text-ink-secondary"');
  });
});
