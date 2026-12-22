// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import type { TaskUsage } from "@/state/store";
import { ComposerContextRing } from "./ComposerContextRing";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;

const usageWith = (context?: Partial<NonNullable<TaskUsage["context"]>>): TaskUsage => ({ input: 0, output: 0, costUsd: null, turns: 1, ...(context ? { context: context as TaskUsage["context"] } : {}) });
const render = async (usage: TaskUsage | undefined) => { await act(async () => root!.render(createElement(ComposerContextRing, { usage }))); };
const ring = () => document.querySelector<HTMLElement>('[role="img"]')!;
const card = () => document.querySelector('[role="tooltip"]');
const said = () => card()?.textContent ?? "";
const focusRing = () => act(async () => ring().focus());

beforeEach(() => { root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(async () => { await act(async () => root?.unmount()); root = null; document.body.replaceChildren(); });

describe("the composer's context ring", () => {
  it("names how full the thread's context is and keeps its card closed until asked", async () => {
    await render(usageWith({ tokens: 338_043, window: 1_000_000 }));
    expect(ring().getAttribute("aria-label")).toBe("Context window, 34% full");
    expect(card()).toBeNull();
  });

  it("shows the share, the tokens used of the window and the tokens left on keyboard focus", async () => {
    await render(usageWith({ tokens: 338_043, window: 1_000_000 }));
    await focusRing();
    for (const words of ["Context window", "34%", "338,043 / 1,000,000 tokens", "661,957 tokens remaining"]) expect(said()).toContain(words);
    expect(ring().getAttribute("aria-describedby")).toBe(card()!.id);
  });

  it("closes on Escape", async () => {
    await render(usageWith({ tokens: 21_008, window: 258_400 }));
    await focusRing();
    expect(card()).not.toBeNull();
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(card()).toBeNull();
  });

  it("never reports fewer than no tokens left once the context has outgrown its window", async () => {
    await render(usageWith({ tokens: 260_000, window: 258_400 }));
    await focusRing();
    expect(said()).toBe("Context window100%260,000 / 258,400 tokens0 tokens remaining");
  });

  it("says what it knows when the window or the usage is not reported", async () => {
    await render(usageWith({ tokens: 21_008 }));
    expect(ring().getAttribute("aria-label")).toBe("Context window");
    await focusRing();
    expect(said()).toContain("21,008 tokens used");
    expect(said()).toContain("Context limit not reported");
    await render(usageWith({ window: 200_000 }));
    expect(said()).toContain("200,000 token capacity");
    expect(said()).toContain("Waiting for context usage");
    await render(undefined);
    expect(said()).toContain("Context usage not reported yet");
  });
});
