import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { CHECK_BOOT_HOLD_MS } from "./routine-check-pacing.ts";
import { RoutineManager, type RoutineChecks } from "./routines.ts";

const START = new Date(2026, 10, 25, 9, 0, 0).getTime();
const HOUR = 60 * 60_000;
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };


describe("a chain in the routine manager", () => {
  function setup() {
    const dir = mkdtempSync(join(tmpdir(), "tako-chain-")); dirs.push(dir);
    let now = START;
    const checked: string[] = [];
    const checks: RoutineChecks = {
      check: async (one) => { checked.push(one.name); return one.name === "Scraper" ? { run: { key: "prb-k", prompt: "p", post: "Found 3 new listings" } } : {}; },
      release: () => {}, settled: () => {},
    };
    const routines = new RoutineManager({
      file: join(dir, "routines.json"), now: () => now, botState: () => "ready", createTask: () => ({ threadId: "t-1" }), startTurn: async () => {},
      postReply: () => {}, checks,
      chainHost: { botName: () => "Pepper", handThread: (botId) => `main-${botId}` },
    });
    return { routines, checked, later: async () => { now += CHECK_BOOT_HOLD_MS + HOUR; await routines.tick(); await settle(); }, now: () => now };
  }
  const every = { type: "interval" as const, everyMinutes: 60, anchorAt: START + HOUR };

  it("wakes the routine that runs after it and hands the report to another bot as an outside event", async () => {
    const { routines, later, checked } = setup();
    const scraper = routines.create({ name: "Scraper", prompt: "p", botId: "b1", schedule: every, probe: { kind: "script", url: "", code: "return scrape;" }, chain: { handTo: { botId: "b2" } } });
    const digest = routines.create({ name: "Digest", prompt: "Summarise", botId: "b1", schedule: { type: "interval", everyMinutes: 1440, anchorAt: START + 48 * HOUR }, chain: { after: [scraper.id] } });
    expect(digest.checks).toEqual(["runs"]);
    await later();
    const done = routines.listRuns().find((one) => one.routineId === scraper.id && one.status === "completed")!;
    expect(done.output).toBe("Found 3 new listings");
    await settle();
    expect(checked).toEqual(["Scraper", "Digest"]);
    const handed = routines.listRuns().find((one) => one.eventSource === "routine")!;
    expect(handed).toMatchObject({ botId: "b2", triggerSource: "webhook", chainHops: 1, resultsThreadId: "main-b2", routineId: `routine:${scraper.id}` });
    expect(handed.prompt).toContain("not the person");
  });

  it("carries on an AI run's reply when its turn completes, but not a run that sent nothing", async () => {
    const { routines } = setup();
    const handed = () => routines.listRuns().filter((one) => one.eventSource === "routine");
    const ai = routines.create({ name: "Watcher", prompt: "p", botId: "b1", schedule: every, chain: { handTo: { botId: "b2" } } });
    for (const [index, text] of [undefined, "Price dropped to 90"].entries()) {
      const run = routines.runNow(ai.id)!;
      await settle();
      const threadId = routines.listRuns().find((one) => one.id === run.id)!.threadId!;
      if (text) routines.handleRuntimeEvent({ type: "item.completed", itemType: "assistant_text", threadId, text } as never);
      routines.handleRuntimeEvent({ type: "turn.completed", threadId, ok: true } as never);
      await settle();
      expect(handed()).toHaveLength(index);
    }
    expect(handed()[0]).toMatchObject({ botId: "b2", resultsThreadId: "main-b2" });
    expect(handed()[0]!.prompt).toContain("Price dropped to 90");
  });

  it("drops the runs check with the after links, and keeps routines without links as they were", () => {
    const { routines } = setup();
    const plain = routines.create({ name: "Plain", prompt: "p", botId: "b1", schedule: every });
    expect(plain.chain).toBeUndefined();
    expect(plain.checks).toBeUndefined();
    const linked = routines.create({ name: "Linked", prompt: "p", botId: "b1", schedule: every, chain: { after: [plain.id] } });
    const unlinked = routines.update(linked.id, { chain: null })!;
    expect(unlinked.chain).toBeUndefined();
    expect(unlinked.checks).toBeUndefined();
    expect(() => routines.create({ name: "Both", prompt: "p", botId: "b1", schedule: every, chain: { after: [plain.id] }, probe: { kind: "script", url: "", code: "return 1;" } })).toThrow(/cannot also have/);
  });
});
