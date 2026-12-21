// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import type { Message } from "@/state/store";
import { CompactedDivider } from "./CompactedDivider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
const render = async (compacted: NonNullable<Message["compacted"]>) => { await act(async () => root!.render(createElement(CompactedDivider, { compacted }))); };
const said = () => document.body.textContent ?? "";
const opener = () => document.querySelector<HTMLButtonElement>("button");

beforeEach(() => { root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(async () => { await act(async () => root?.unmount()); root = null; document.body.replaceChildren(); });

describe("where a thread's context was compacted", () => {
  it("says how much is being compacted while it runs", async () => {
    await render({ state: "running", tokensBefore: 240_000 });
    expect(said()).toBe("Compacting 240k tokens…");
    await render({ state: "running" });
    expect(said()).toBe("Compacting…");
  });

  it("says what it came down to once done, and that it stopped when the turn ended first", async () => {
    await render({ state: "done", tokensBefore: 240_000, tokensAfter: 18_000 });
    expect(said()).toBe("Compacted 240k → 18k tokens");
    await render({ state: "done", tokensAfter: 18_000 });
    expect(said()).toBe("Compacted to 18k tokens");
    await render({ state: "stopped", tokensBefore: 240_000 });
    expect(said()).toBe("Compaction stopped");
  });

  it("opens the summary the bot carries on from, and closes it again", async () => {
    await render({ state: "done", tokensBefore: 240_000, tokensAfter: 18_000, summary: "The person wants the **build fixed** first." });
    expect(said()).not.toContain("build fixed");
    await act(async () => opener()!.click());
    expect(said()).toContain("The person wants the build fixed first.");
    expect(opener()!.getAttribute("aria-expanded")).toBe("true");
    await act(async () => opener()!.click());
    expect(said()).not.toContain("build fixed");
  });

  it("has nothing to open without a summary", async () => {
    await render({ state: "done", tokensBefore: 240_000, tokensAfter: 18_000 });
    expect(opener()).toBeNull();
  });
});
