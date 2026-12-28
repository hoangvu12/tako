// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { RuntimeEvent } from "../../../../../../packages/shared/runtime-events";
import { dropContextsTheRecordReplaces, forgetLiveContexts, noteContextEvent } from "@/state/live-context";
import type { TaskUsage } from "@/state/store";
import { ComposerContextRing } from "./ComposerContextRing";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;

const usageWith = (context?: Partial<NonNullable<TaskUsage["context"]>>): TaskUsage => ({ input: 0, output: 0, costUsd: null, turns: 1, ...(context ? { context: context as TaskUsage["context"] } : {}) });
const render = async (usage: TaskUsage | undefined) => { await act(async () => root!.render(createElement(ComposerContextRing, { threadId: "t1", usage }))); };
const ring = () => document.querySelector<HTMLElement>('[role="img"]')!;
const card = () => document.querySelector('[role="tooltip"]');
const said = () => card()?.textContent ?? "";
const engine = (event: { type: "thread.token-usage.updated"; contextTokens: number } | { type: "context.compaction"; phase: "ended"; tokensAfter?: number }) =>
  act(async () => noteContextEvent({ eventId: "e", provider: "claude", threadId: "t1", createdAt: "", input: 0, output: 0, ...event } as RuntimeEvent));
const name = () => ring().getAttribute("aria-label");
const focusRing = async () => {
  await act(async () => ring().focus());
  await act(async () => {});
};

beforeEach(() => { root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(async () => { await act(async () => root?.unmount()); root = null; document.body.replaceChildren(); forgetLiveContexts(); vi.useRealTimers(); });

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

  it("follows a running turn, growing at most once a second and shrinking at once", async () => {
    vi.useFakeTimers();
    await render(usageWith({ tokens: 20_000, window: 200_000 }));
    await engine({ type: "thread.token-usage.updated", contextTokens: 40_000 });
    expect(name()).toBe("Context window, 20% full");
    await engine({ type: "thread.token-usage.updated", contextTokens: 60_000 });
    await engine({ type: "thread.token-usage.updated", contextTokens: 80_000 });
    await render(usageWith({ tokens: 20_000, window: 200_000 }));
    expect(name()).toBe("Context window, 20% full");
    await act(async () => vi.advanceTimersByTime(1_000));
    expect(name()).toBe("Context window, 40% full");
    await engine({ type: "context.compaction", phase: "ended", tokensAfter: 10_000 });
    expect(name()).toBe("Context window, 5% full");
  });

  it("shows no size after a compaction that gives none, until the next answer", async () => {
    await render(usageWith({ tokens: 180_000, window: 200_000 }));
    await engine({ type: "context.compaction", phase: "ended" });
    expect(name()).toBe("Context window");
    await focusRing();
    expect(said()).toContain("Waiting for context usage");
    await engine({ type: "thread.token-usage.updated", contextTokens: 30_000 });
    expect(name()).toBe("Context window, 15% full");
  });

  it("goes back to the thread's record when its turn is over", async () => {
    await render(usageWith({ tokens: 20_000, window: 200_000 }));
    await engine({ type: "thread.token-usage.updated", contextTokens: 40_000 });
    dropContextsTheRecordReplaces([{ threadId: "t1", busy: false }]);
    await render(usageWith({ tokens: 60_000, window: 200_000 }));
    expect(name()).toBe("Context window, 30% full");
  });
});
