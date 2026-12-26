import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  armIdleClose, idleEnginesAllowed, keepWarm, sessionIdleMs, SMALL_BOX_IDLE_MS, stopIdleClose, warmEngineKeys,
} from "./session-idle.ts";

const GB = 1024 ** 3;
const DESKTOP = 16 * GB;

describe("sessionIdleMs", () => {
  it("defaults to ten minutes", () => {
    expect(sessionIdleMs("CLAUDE", {}, DESKTOP)).toBe(10 * 60_000);
    expect(sessionIdleMs("ACP", {}, DESKTOP)).toBe(10 * 60_000);
  });

  it("keeps an idle engine two and a half minutes on a box of 1.5 GB or less, unless configured", () => {
    expect(sessionIdleMs("CLAUDE", {}, 1.5 * GB)).toBe(SMALL_BOX_IDLE_MS);
    expect(sessionIdleMs("ACP", {}, 512 * 1024 ** 2)).toBe(SMALL_BOX_IDLE_MS);
    expect(sessionIdleMs("ACP", {}, 2 * GB)).toBe(10 * 60_000);
    expect(sessionIdleMs("CLAUDE", { TAKO_SESSION_IDLE_MS: "600000" }, GB)).toBe(600_000);
    expect(sessionIdleMs("ACP", { TAKO_ACP_SESSION_IDLE_MIN_MS: "200000" }, GB)).toBe(200_000);
  });

  it("honors each harness's own legacy names", () => {
    expect(sessionIdleMs("CLAUDE", { TAKO_CLAUDE_SESSION_IDLE_MS: "120000" })).toBe(120_000);
    expect(sessionIdleMs("ACP", { TAKO_ACP_SESSION_IDLE_MS: "120000" })).toBe(120_000);
    expect(sessionIdleMs("CLAUDE", { TAKO_SESSION_IDLE_MS: "1", TAKO_CLAUDE_SESSION_IDLE_MIN_MS: "30000" })).toBe(30_000);
    expect(sessionIdleMs("ACP", { TAKO_SESSION_IDLE_MS: "1", TAKO_ACP_SESSION_IDLE_MIN_MS: "30000" })).toBe(30_000);
  });

  it("lets the unified names set every harness at once, below a per-harness override", () => {
    expect(sessionIdleMs("CLAUDE", { TAKO_SESSION_IDLE_MS: "90000" })).toBe(90_000);
    expect(sessionIdleMs("ACP", { TAKO_SESSION_IDLE_MS: "90000", TAKO_ACP_SESSION_IDLE_MS: "120000" })).toBe(120_000);
    expect(sessionIdleMs("ACP", { TAKO_SESSION_IDLE_MS: "1", TAKO_SESSION_IDLE_MIN_MS: "4000", TAKO_ACP_SESSION_IDLE_MIN_MS: "30000" })).toBe(30_000);
    expect(sessionIdleMs("CLAUDE", { TAKO_SESSION_IDLE_MS: "1", TAKO_SESSION_IDLE_MIN_MS: "4000" })).toBe(10_000);
  });

  it("never floors below ten seconds, however low the configured minimum", () => {
    expect(sessionIdleMs("CLAUDE", { TAKO_SESSION_IDLE_MS: "1", TAKO_CLAUDE_SESSION_IDLE_MIN_MS: "2000" })).toBe(10_000);
    expect(
      sessionIdleMs("CLAUDE", { TAKO_CLAUDE_SESSION_IDLE_MS: "15000", TAKO_CLAUDE_SESSION_IDLE_MIN_MS: "2000" }),
    ).toBe(15_000);
    expect(
      sessionIdleMs("ACP", { TAKO_ACP_SESSION_IDLE_MS: "1", TAKO_ACP_SESSION_IDLE_MIN_MS: "2000" }),
    ).toBe(10_000);
    expect(sessionIdleMs("ACP", { TAKO_SESSION_IDLE_MS: "1", TAKO_SESSION_IDLE_MIN_MS: "-5" })).toBe(10_000);
  });

  it("rejects unusable delays before the floor instead of coercing them to a 1 ms timer", () => {
    for (const raw of ["not-a-number", "0", "-5", "", "Infinity", "1e309", "2147483648"]) {
      expect(sessionIdleMs("CLAUDE", { TAKO_CLAUDE_SESSION_IDLE_MS: raw }, DESKTOP)).toBe(10 * 60_000);
      expect(sessionIdleMs("ACP", { TAKO_SESSION_IDLE_MS: raw }, DESKTOP)).toBe(10 * 60_000);
    }
    expect(sessionIdleMs("CLAUDE", { TAKO_CLAUDE_SESSION_IDLE_MS: "2147483647" })).toBe(2_147_483_647);
    expect(sessionIdleMs("ACP", { TAKO_SESSION_IDLE_MS: "1", TAKO_ACP_SESSION_IDLE_MIN_MS: "Infinity" })).toBe(10_000);
  });
});

describe("idle engines on a small box", () => {
  const small = { bytes: GB };
  const engine = (busy = false) => {
    const state = { busy, closed: 0 };
    return { state, warm: { idle: () => !state.busy, close: () => { state.closed += 1; } } };
  };
  afterEach(() => { for (const key of warmEngineKeys()) stopIdleClose(key, null); });

  it("allows one idle engine once less than half of a small box is free, and caps desktop idle engines too", () => {
    expect(idleEnginesAllowed(small, 0.4 * GB, {})).toBe(1);
    expect(idleEnginesAllowed(small, 0.6 * GB, {})).toBe(Infinity);
    expect(idleEnginesAllowed({ bytes: DESKTOP }, 8 * GB, {})).toBe(4);
    expect(idleEnginesAllowed({ bytes: DESKTOP }, 2 * GB, {})).toBe(2);
    expect(idleEnginesAllowed({ bytes: 8 * GB }, 4 * GB, {})).toBe(2);
    expect(idleEnginesAllowed({ bytes: DESKTOP }, 0, { TAKO_MAX_IDLE_ENGINES: "6" })).toBe(6);
    expect(idleEnginesAllowed({ bytes: DESKTOP }, 0, { TAKO_MAX_IDLE_ENGINES: "Infinity" })).toBe(Infinity);
  });

  it("closes the engine idle longest when another goes idle and memory is tight, never a busy one", () => {
    const [a, b, c] = [engine(), engine(true), engine()];
    keepWarm("a", a.warm, small, () => 0.6 * GB);
    keepWarm("b", b.warm, small, () => 0.6 * GB);
    expect(a.state.closed).toBe(0);
    keepWarm("c", c.warm, small, () => 0.3 * GB);
    expect([a.state.closed, b.state.closed, c.state.closed]).toEqual([1, 0, 0]);
    expect(warmEngineKeys()).toEqual(["c"]);
  });

  it("caps idle engines on a desktop box and forgets one once it closes or works again", () => {
    const [a, b, c, d, e] = [engine(), engine(), engine(), engine(), engine()];
    for (const [key, item] of [["a", a], ["b", b], ["c", c], ["d", d]] as const) {
      keepWarm(key, item.warm, { bytes: DESKTOP }, () => 8 * GB, {});
    }
    expect([a.state.closed, b.state.closed, c.state.closed, d.state.closed]).toEqual([0, 0, 0, 0]);
    keepWarm("e", e.warm, { bytes: DESKTOP }, () => 8 * GB, {});
    expect(a.state.closed).toBe(1);
    expect(warmEngineKeys()).toEqual(["b", "c", "d", "e"]);
    for (const key of warmEngineKeys()) stopIdleClose(key, null);
    keepWarm("a", a.warm, small, () => 0.6 * GB);
    stopIdleClose("a", null);
    keepWarm("b", b.warm, small, () => 0.1 * GB);
    expect(a.state.closed).toBe(1);
  });

  it("closes on its timer like any idle engine", () => {
    vi.useFakeTimers();
    try {
      const a = engine();
      const timer = armIdleClose("a", 150_000, a.warm);
      vi.advanceTimersByTime(149_999);
      expect(a.state.closed).toBe(0);
      vi.advanceTimersByTime(1);
      expect(a.state.closed).toBe(1);
      stopIdleClose("a", timer);
    } finally {
      vi.useRealTimers();
    }
  });
});
