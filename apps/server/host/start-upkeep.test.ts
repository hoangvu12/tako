import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { EVENTS_DIR } from "../config.ts";
import type { TaskRecord } from "../store.ts";
import { startUpkeep, THREAD_LOG_RETENTION_SWEEP_MS } from "./start-upkeep.ts";

const task = (threadId: string, extra: Partial<TaskRecord> = {}) => ({ threadId, closedBy: { at: 1 }, archivedAt: null, unread: false, ...extra }) as TaskRecord;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("start-up upkeep", () => {
  it("runs its first pass once the server answers, not before, then the logs' sweep once a day", async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    startUpkeep({
      bots: () => [{ id: "bot", tasks: [task("quiet"), task("working"), task("handed", { unread: true })] }],
      retentionDays: () => 30,
      maxLogBytes: () => null,
      busy: (_botId, threadId) => threadId === "working",
      openDirectHandoff: (threadId) => threadId === "quiet",
      cleanupPartials: () => { calls.push("partials"); return 0; },
      sweepLogs: (candidates, days) => {
        calls.push(`logs ${days}: ${[...candidates].map((c) => `${c.threadId}${c.busy ? " busy" : ""}${c.openDirectHandoff ? " handoff" : ""}${c.unread ? " unread" : ""}`).join(", ")}`);
        return 0;
      },
    });
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);
    const pass = "logs 30: quiet handoff, working busy, handed unread";
    expect(calls).toEqual(["partials", pass]);
    await vi.advanceTimersByTimeAsync(THREAD_LOG_RETENTION_SWEEP_MS - 1);
    expect(calls).toEqual(["partials", pass]);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(["partials", pass, pass]);
  });

  it("still sweeps the logs when the partials fail, and sweeps none without a retention", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const swept: number[] = [];
    let retention: number | null = 7;
    startUpkeep({
      bots: () => [{ id: "bot", tasks: [task("old")] }],
      retentionDays: () => retention,
      maxLogBytes: () => null,
      busy: () => false,
      openDirectHandoff: () => false,
      cleanupPartials: () => { throw new Error("disk gone"); },
      sweepLogs: (_candidates, days) => { swept.push(days); return 0; },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(warn).toHaveBeenCalledWith("attachments: startup partial cleanup failed: disk gone");
    expect(swept).toEqual([7]);
    retention = null;
    await vi.advanceTimersByTimeAsync(THREAD_LOG_RETENTION_SWEEP_MS);
    expect(swept).toEqual([7]);
  });

  it("trims logs over the size limit at start, except a running thread's", async () => {
    const logOf = (threadId: string) => join(EVENTS_DIR, `${threadId}.ndjson`);
    const text = Array.from({ length: 100 }, (_, i) => `{"line":${i}}\n`).join("");
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    mkdirSync(EVENTS_DIR, { recursive: true });
    for (const threadId of ["upkeep-running", "upkeep-open"]) {
      writeFileSync(logOf(threadId), text);
      utimesSync(logOf(threadId), twoHoursAgo, twoHoursAgo);
    }
    startUpkeep({
      bots: () => [{ id: "bot", tasks: [task("upkeep-running"), task("upkeep-open", { closedBy: undefined, unread: true })] }],
      retentionDays: () => null,
      maxLogBytes: () => 500,
      busy: (_botId, threadId) => threadId === "upkeep-running",
      openDirectHandoff: () => false,
      cleanupPartials: () => 0,
    });
    await expect.poll(() => readFileSync(logOf("upkeep-open"), "utf8").length).toBeLessThanOrEqual(250);
    expect(readFileSync(logOf("upkeep-open"), "utf8")).toContain('{"line":99}');
    expect(readFileSync(logOf("upkeep-running"), "utf8")).toBe(text);
  });
});
