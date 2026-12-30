import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { PurchaseGate } from "./purchase-gate.ts";

const ELEVEN_MINUTES = 11 * 60_000;
afterEach(() => { vi.useRealTimers(); });

describe("a yes to a purchase", () => {
  it("lets the conversation take one step, and is given back when that step failed", () => {
    const gate = new PurchaseGate();
    expect(gate.spend("s1")).toBe(false);
    gate.grant("s1", "$45.00");
    expect(gate.spend("s1")).toBe(true);
    gate.stepEnded("s1", false);
    expect(gate.spend("s1")).toBe(true);
    gate.stepEnded("s1", true);
    expect(gate.spend("s1")).toBe(false);
  });

  it("is not given back when nobody watches and the step ran, but is when it was stopped before it ran", async () => {
    const gate = new PurchaseGate();
    gate.grant("s1", "$45.00", { mayTryOnce: true });
    await gate.askBeyondYes("s1", { kind: "buy", besidesBuying: { kind: "browser-commit" } }, async () => "Not now.");
    expect(gate.spend("s1")).toBe(true);
    gate.stepEnded("s1", false, true);
    expect(gate.spend("s1")).toBe(true);
    gate.stepEnded("s1", false);
    expect(gate.spend("s1")).toBe(false);
  });

  it("lasts ten minutes and stays with its own conversation", () => {
    vi.useFakeTimers();
    const gate = new PurchaseGate();
    gate.grant("s1", "$45.00");
    expect(gate.spend("s2")).toBe(false);
    vi.advanceTimersByTime(ELEVEN_MINUTES);
    expect(gate.spend("s1")).toBe(false);
  });
});

describe("a step that buys and may do something else too", () => {
  const ENTER = { kind: "buy", button: "Enter", besidesBuying: { kind: "computer-commit", button: "Enter" } };

  it("uses up the yes and is asked about only as the other thing it may do", async () => {
    const gate = new PurchaseGate(), asked: string[] = [];
    const press = (refusal: string | null) => gate.askBeyondYes("s1", ENTER, async ({ kind }) => { asked.push(kind); return refusal; });
    gate.grant("s1", "$45.00");
    expect([await press(null), await press("Confirm it first.")]).toEqual([null, "Confirm it first."]);
    expect(asked).toEqual(["computer-commit", "buy"]);
  });

  it("leaves a yes another step is using alone when it is refused meanwhile", async () => {
    const gate = new PurchaseGate();
    gate.grant("s1", "$45.00");
    gate.spend("s1");
    await gate.askBeyondYes("s1", ENTER, async () => "Confirm it first.");
    gate.stepEnded("s1", true);
    expect(gate.spend("s1")).toBe(false);
  });

  it("gives the yes back when it was refused", async () => {
    const gate = new PurchaseGate();
    gate.grant("s1", "$45.00");
    await gate.askBeyondYes("s1", ENTER, async () => "The person said no.");
    expect(gate.spend("s1")).toBe(true);
  });
});
