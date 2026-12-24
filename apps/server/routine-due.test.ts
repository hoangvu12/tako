import { describe, expect, it } from "vite-plus/test";
import { enabledHereOf, schedulerDueOf, wakeHoldOf, withHeldTurn } from "./routine-due.ts";

const MINUTE = 60_000;
const NOW = Date.UTC(2026, 9, 24, 9, 0);
const watch = (fields: Record<string, unknown> = {}) =>
  ({ enabled: true, nextRunAt: NOW + 10 * MINUTE, checks: ["calendar", "mail", "runs"] as const, ...fields }) as Parameters<typeof wakeHoldOf>[0][number];

describe("wakeHoldOf: the desktop", () => {
  it("is held only for a meeting prep, never for a plain check", () => {
    const horizon = 2 * 60 * MINUTE;
    expect(wakeHoldOf([watch({ checkedAt: NOW - 2 * 60 * MINUTE })], [], NOW, horizon)).toEqual({ hold: false });
    expect(wakeHoldOf([watch({ checkedAt: NOW, wakeAt: NOW + 25 * MINUTE })], [], NOW, horizon)).toEqual({ hold: true, reason: "due", at: NOW + 25 * MINUTE });
  });
});

describe("schedulerDueOf: when this process's scheduler next has work", () => {
  type Run = Parameters<typeof schedulerDueOf>[1][number];
  const run = (fields: Partial<Run>) => ({ status: "running", ...fields }) as Run;

  it("is null with nothing enabled, queued or limited", () => {
    expect(schedulerDueOf([], [], NOW, NOW)).toBeNull();
    expect(schedulerDueOf([{ enabled: false, nextRunAt: NOW }], [run({ status: "completed" }), run({ startedAt: NOW })], NOW, NOW)).toBeNull();
  });

  it("the next run, a check no sooner than checks may start, and a check's meeting wake", () => {
    expect(schedulerDueOf([{ enabled: true, nextRunAt: NOW + 5 * MINUTE }, { enabled: true, nextRunAt: NOW + 3 * MINUTE }], [], NOW, NOW)).toBe(NOW + 3 * MINUTE);
    expect(schedulerDueOf([watch({ nextRunAt: NOW - MINUTE })], [], NOW, NOW + 2 * MINUTE)).toBe(NOW + 2 * MINUTE);
    expect(schedulerDueOf([watch({ wakeAt: NOW + MINUTE })], [], NOW, NOW)).toBe(NOW + MINUTE);
    expect(schedulerDueOf([{ enabled: true, nextRunAt: null, wakeAt: NOW + MINUTE }], [], NOW, NOW)).toBeNull();
  });

  it("leaves out routines whose target is gone", () => {
    const gone = { enabled: true, nextRunAt: NOW - MINUTE, botId: "gone" };
    expect(schedulerDueOf([gone, { enabled: true, nextRunAt: NOW + MINUTE, botId: "here" }], [], NOW, NOW, (routine) => routine.botId === "gone")).toBe(NOW + MINUTE);
  });

  it("a queued run now or at its retry, and a started run when its active time reaches the limit", () => {
    expect(schedulerDueOf([], [run({ status: "queued" })], NOW, NOW)).toBe(NOW);
    expect(schedulerDueOf([], [run({ status: "queued", retryAt: NOW + MINUTE })], NOW, NOW)).toBe(NOW + MINUTE);
    expect(schedulerDueOf([], [run({ startedAt: NOW - 10 * MINUTE, timeoutMinutes: 30 })], NOW, NOW)).toBe(NOW + 20 * MINUTE);
    expect(schedulerDueOf([], [run({ status: "waiting", startedAt: NOW - 10 * MINUTE, waitedMs: 5 * MINUTE, timeoutMinutes: 30 })], NOW, NOW)).toBe(NOW + 25 * MINUTE);
    expect(schedulerDueOf([], [run({ startedAt: NOW - 40 * MINUTE, timeoutMinutes: 30 })], NOW, NOW)).toBe(NOW);
  });
});

describe("enabledHereOf: the routines the desktop's keep-awake while plugged in waits on", () => {
  it("counts enabled routines on this machine, not paused or cloud ones", () => {
    expect(enabledHereOf([])).toBe(0);
    expect(enabledHereOf([
      { enabled: true, runOn: "maus" },
      { enabled: true, runOn: "maus" },
      { enabled: false, runOn: "maus" },
      { enabled: true, runOn: "cloud" },
    ])).toBe(2);
  });
});

describe("withHeldTurn: a chat turn waiting for a usage limit", () => {
  const horizon = 60 * MINUTE;
  it("holds the desktop awake within the hour before the turn carries on", () => {
    expect(withHeldTurn({ hold: false }, NOW + 20 * MINUTE, NOW, horizon)).toEqual({ hold: true, reason: "due", at: NOW + 20 * MINUTE });
    expect(withHeldTurn({ hold: false }, NOW + 3 * 60 * MINUTE, NOW, horizon)).toEqual({ hold: false });
    expect(withHeldTurn({ hold: false }, undefined, NOW, horizon)).toEqual({ hold: false });
  });
  it("keeps a running routine's or a sooner routine's own reason", () => {
    expect(withHeldTurn({ hold: true, reason: "running" }, NOW + MINUTE, NOW, horizon)).toEqual({ hold: true, reason: "running" });
    expect(withHeldTurn({ hold: true, reason: "due", at: NOW + MINUTE }, NOW + 5 * MINUTE, NOW, horizon)).toEqual({ hold: true, reason: "due", at: NOW + MINUTE });
    expect(withHeldTurn({ hold: true, reason: "due", at: NOW + 30 * MINUTE }, NOW + 5 * MINUTE, NOW, horizon)).toEqual({ hold: true, reason: "due", at: NOW + 5 * MINUTE });
  });
});
