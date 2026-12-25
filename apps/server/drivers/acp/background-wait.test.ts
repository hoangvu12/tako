import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { WAKE_QUIET_MS, backgroundCall, backgroundWaitMs, observeBackground, waitForWake } from "./background-wait.ts";

afterEach(() => vi.unstubAllEnvs());

describe("Antigravity background calls", () => {
  it.each([
    [{ name: "schedule", rawInput: { DurationSeconds: 30, Prompt: "wake" } }, { kind: "wakes", firesInMs: 30_000 }],
    [{ title: "Run schedule", kind: "other", rawInput: { DurationSeconds: 45 } }, { kind: "wakes", firesInMs: 45_000 }],
    [{ name: "schedule", rawInput: { DurationSeconds: 3 * 60 * 60 } }, { kind: "endless" }],
    [{ name: "schedule", rawInput: { Cron: "*/5 * * * *" } }, { kind: "endless" }],
    [{ name: "run_command", kind: "execute", rawInput: { CommandLine: "pnpm typecheck", IsDaemon: false } }, { kind: "wakes" }],
    [{ name: "run_command", kind: "execute", rawInput: { CommandLine: "pnpm dev", IsDaemon: true } }, { kind: "endless" }],
    [{ name: "invoke_subagent", kind: "other", rawInput: {} }, { kind: "wakes" }],
    [{ name: "view_file", kind: "read", rawInput: { AbsolutePath: "/a" } }, { kind: "other" }],
    [{ title: "Run manage_task", kind: "other", rawInput: { Action: "status" } }, { kind: "other" }],
  ])("reads %o as %o", (update, call) => {
    expect(backgroundCall(update)).toEqual(call);
  });

  it("waits on timers only until a while past the last one fires, and on other work up to the cap", () => {
    vi.stubEnv("TAKO_ACP_BACKGROUND_WAIT_MS", String(10 * 60_000));
    expect(backgroundWaitMs([{ kind: "wakes", firesInMs: 30_000 }, { kind: "wakes", firesInMs: 60_000 }])).toBe(60_000 + WAKE_QUIET_MS);
    expect(backgroundWaitMs([{ kind: "wakes", firesInMs: 30_000 }, { kind: "wakes" }])).toBe(10 * 60_000);
    expect(backgroundWaitMs([{ kind: "wakes", firesInMs: 9 * 60_000 }])).toBe(10 * 60_000);
  });
});

describe("a turn waiting on a timer", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const waiting = () => {
    const turn: Parameters<typeof waitForWake>[0] = {
      runningTools: new Set(["timer"]), asks: { size: 0 }, backgroundCalls: new Map([["timer", { kind: "wakes", firesInMs: 30_000 }]]),
      backgroundProgress: new Map(), backgroundWait: null, stopQuietWatch: null, flushAssistantText: () => {},
    };
    const end = vi.fn(() => turn.backgroundWait?.stop());
    expect(waitForWake(turn, () => {}, end)).toBe(true);
    const fire = () => {
      vi.advanceTimersByTime(30_000);
      turn.runningTools.delete("timer");
      observeBackground(turn, { sessionUpdate: "tool_call_update", toolCallId: "timer", status: "completed" }, null);
    };
    return { turn, end, fire };
  };

  it("lets the wake finish a build that takes longer than two minutes, then ends", () => {
    const { turn, end, fire } = waiting();
    fire();
    turn.runningTools.add("build");
    observeBackground(turn, { sessionUpdate: "tool_call", toolCallId: "build", kind: "execute", rawInput: { CommandLine: "pnpm build" } }, null);
    vi.advanceTimersByTime(5 * 60_000);
    expect(end).not.toHaveBeenCalled();
    turn.runningTools.delete("build");
    observeBackground(turn, { sessionUpdate: "tool_call_update", toolCallId: "build", status: "completed" }, null);
    observeBackground(turn, { sessionUpdate: "usage_update" }, null);
    vi.advanceTimersByTime(2_000);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it("keeps an approval the wake opened until the person answers it", () => {
    const { turn, end, fire } = waiting();
    fire();
    turn.asks.size = 1;
    vi.advanceTimersByTime(25 * 60_000);
    expect(end).not.toHaveBeenCalled();
    turn.asks.size = 0;
    vi.advanceTimersByTime(15 * 60_000);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it("still ends two minutes past the timer when only the timer reports and the agent never wakes", () => {
    const { turn, end } = waiting();
    vi.advanceTimersByTime(30_000);
    observeBackground(turn, { sessionUpdate: "tool_call_update", toolCallId: "timer", status: "in_progress" }, null);
    vi.advanceTimersByTime(WAKE_QUIET_MS);
    expect(end).toHaveBeenCalledTimes(1);
  });
});
