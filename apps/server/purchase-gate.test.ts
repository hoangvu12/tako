import { describe, expect, it } from "vite-plus/test";

import { PurchaseGate } from "./purchase-gate.ts";

const ELEVEN_MINUTES = 11 * 60_000;

describe("a person's yes to a purchase", () => {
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
    const clock = { now: 0 };
    const gate = new PurchaseGate(() => clock.now);
    gate.grant("s1");
    expect(gate.spend("s2")).toBe(false);
    clock.now = ELEVEN_MINUTES;
    expect(gate.spend("s1")).toBe(false);
  });

  it("says it stands without using it up, until it is taken back", () => {
    const clock = { now: 0 };
    const gate = new PurchaseGate(() => clock.now);
    gate.grant("s1"); gate.grant("s2");
    expect([gate.confirmed("s1"), gate.confirmed("s1"), gate.confirmed("another")]).toEqual([true, true, false]);
    gate.revoke("s1");
    expect([gate.confirmed("s1"), gate.spend("s1")]).toEqual([false, false]);
    clock.now = ELEVEN_MINUTES;
    expect(gate.confirmed("s2")).toBe(false);
  });
});
