import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { EVENTS_DIR } from "../config.ts";
import { memoryStoreDb } from "../message-db.ts";
import type { TaskRecord } from "../store.ts";
import { RETIRED_FACTS_KEEP_MS, startUpkeep, DAILY_SWEEP_MS } from "./start-upkeep.ts";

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
    await vi.advanceTimersByTimeAsync(DAILY_SWEEP_MS - 1);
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
    await vi.advanceTimersByTimeAsync(DAILY_SWEEP_MS);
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

  it("drops a fact deleted by hand 180 days after it went, at the first pass and once a day, and no other fact", async () => {
    vi.useFakeTimers();
    const DAY = 24 * 60 * 60_000;
    const insert = memoryStoreDb().prepare("INSERT INTO memory_facts (id, owner, file, ident, text, learned_at, retired_at, status, source, trust) VALUES (?, 'bot-upkeep', 'MEMORY.md', ?, ?, 0, ?, ?, 'typed', 'high')");
    const fact = (id: string, status: string, retiredAt: number | null) => insert.run(id, id, id, retiredAt, status);
    fact("long-gone", "suppressed", Date.now() - RETIRED_FACTS_KEEP_MS - 1);
    fact("gone-tomorrow", "suppressed", Date.now() - RETIRED_FACTS_KEEP_MS + DAY / 2);
    fact("just-deleted", "suppressed", Date.now());
    fact("replaced", "superseded", 0);
    fact("known", "active", null);
    const left = () => memoryStoreDb().prepare("SELECT id FROM memory_facts WHERE owner = 'bot-upkeep' ORDER BY id").all().map((row) => row.id);
    startUpkeep({ bots: () => [], retentionDays: () => null, maxLogBytes: () => null, busy: () => false, openDirectHandoff: () => false, cleanupPartials: () => 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(left()).toEqual(["gone-tomorrow", "just-deleted", "known", "replaced"]);
    await vi.advanceTimersByTimeAsync(DAY);
    expect(left()).toEqual(["just-deleted", "known", "replaced"]);
  });
});
