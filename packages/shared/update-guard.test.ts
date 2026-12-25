import { describe, expect, it } from "vite-plus/test";
import { compareVersions, taskFailure } from "./update-guard.ts";

describe("update guard", () => {
  it("compares versions as numbers", () => {
    expect(compareVersions("1.10.0", "1.9.9")).toBe(1);
    expect(compareVersions("1.4.2", "1.4.2")).toBe(0);
    expect(compareVersions("junk", "0.0.1")).toBe(-1);
  });

  it("reads a task failure from the run's own cause, never from a crash, a restart or an unknown error", () => {
    expect(taskFailure({ status: "failed", failedFor: "bot_failed", error: "Nitter returned 403, so current post metrics could not be reconciled." })).toBe(true);
    expect(taskFailure({ status: "failed", failedFor: "unanswered", error: "Nobody answered." })).toBe(true);
    expect(taskFailure({ status: "missed", error: "The computer was asleep." })).toBe(true);
    expect(taskFailure({ status: "failed", error: "The assigned bot no longer exists" })).toBe(true);
    expect(taskFailure({ status: "failed", error: "You've hit your usage limit. Try again at 5pm." })).toBe(true);
    expect(taskFailure({ status: "failed", failedFor: "restarted", error: "Tako restarted twice while this ran" })).toBe(false);
    expect(taskFailure({ status: "failed", failedFor: "not_ready", error: "Claude Code is not installed" })).toBe(false);
    expect(taskFailure({ status: "failed", failedFor: "stalled", error: "It stopped answering." })).toBe(false);
    expect(taskFailure({ status: "failed", error: "TypeError: cannot read properties of undefined" })).toBe(false);
    expect(taskFailure({ status: "completed" })).toBe(false);
  });
});
