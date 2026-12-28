import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { PurchaseGate } from "./purchase-gate.ts";

const ELEVEN_MINUTES = 11 * 60_000;
afterEach(() => { vi.useRealTimers(); });

describe("a yes to a purchase", () => {
  it("lets the browser take one step, and is given back when that step failed", () => {
    const gate = new PurchaseGate();
    expect(gate.spend("s1")).toBe(false);
    gate.grant("s1");
    expect(gate.spend("s1")).toBe(true);
    gate.stepEnded("s1", false);
    expect(gate.spend("s1")).toBe(true);
    gate.stepEnded("s1", true);
    expect(gate.spend("s1")).toBe(false);
  });

  it("lasts ten minutes and stays with its own browser", () => {
    vi.useFakeTimers();
    const gate = new PurchaseGate();
    gate.grant("s1");
    expect(gate.spend("s2")).toBe(false);
    vi.advanceTimersByTime(ELEVEN_MINUTES);
    expect(gate.spend("s1")).toBe(false);
  });

  it("covers one purchase, whether the conversation or its browser buys first", () => {
    const gate = new PurchaseGate();
    for (const [first, other] of [["chat", "browser"], ["browser", "chat"]] as const) {
      gate.grant("chat", "browser");
      expect(gate.spend(first)).toBe(true);
      expect(gate.spend(other)).toBe(false);
      gate.stepEnded(first, false);
      expect(gate.spend(other)).toBe(true);
      gate.stepEnded(other, true);
      expect([gate.spend(first), gate.spend(other)]).toEqual([false, false]);
    }
  });
});

describe("a step that buys and may do something else too", () => {
  const ENTER = { kind: "buy", button: "Enter", besidesBuying: { kind: "computer-commit", button: "Enter" } };

  it("uses up the yes and is asked about only as the other thing it may do", async () => {
    const gate = new PurchaseGate(), asked: string[] = [];
    const press = (refusal: string | null) => gate.askBeyondYes("s1", ENTER, async ({ kind }) => { asked.push(kind); return refusal; });
    gate.grant("s1");
    expect([await press(null), await press("Confirm it first.")]).toEqual([null, "Confirm it first."]);
    expect(asked).toEqual(["computer-commit", "buy"]);
  });

  it("leaves a yes another step is using alone when it is refused meanwhile", async () => {
    const gate = new PurchaseGate();
    gate.grant("s1");
    gate.spend("s1");
    await gate.askBeyondYes("s1", ENTER, async () => "Confirm it first.");
    gate.stepEnded("s1", true);
    expect(gate.spend("s1")).toBe(false);
  });

  it("gives the yes back when it was refused", async () => {
    const gate = new PurchaseGate();
    gate.grant("s1");
    await gate.askBeyondYes("s1", ENTER, async () => "The person said no.");
    expect(gate.spend("s1")).toBe(true);
  });
});
