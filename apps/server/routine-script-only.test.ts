import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { RoutineProbe } from "../../packages/shared/routines.ts";
import { CHECK_BOOT_HOLD_MS, CHECK_RUNS_PER_DAY, checkRunsLeft, type RoutineCheckContext } from "./routine-check-pacing.ts";
import { createRoutineProbes } from "./routine-probe.ts";
import type { ScriptOutcome } from "./routine-script.ts";
import { ROUTINE_RESTARTED, RoutineManager, type Routine, type RoutineChecks, type RoutineManagerOptions, type RoutineRun } from "./routines.ts";

const HOUR = 60 * 60_000;
const START = new Date(2026, 10, 20, 9, 0, 0).getTime();
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const tempDir = () => { const dir = mkdtempSync(join(tmpdir(), "tako-script-only-")); dirs.push(dir); return dir; };
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

const postingProbe: RoutineProbe = { kind: "script", url: "", code: "return report;", post: true };
const posting = { id: "r1", probe: postingProbe, checks: ["probe"], prompt: "p" } as Routine;

function probesReturning(result: () => ScriptOutcome) {
  return createRoutineProbes({ rules: () => ({ askFirst: [], neverAsk: [] }), dataDir: tempDir(), now: () => START, script: async () => result() });
}

describe("a script check that starts a run on new output", () => {
  it("shows only what the check before it returned, also when that was nothing", async () => {
    let output = "3 open orders";
    const probes = probesReturning(() => ({ outcome: "returned", output }));
    const watching = { ...posting, probe: { kind: "script", url: "", code: "return orders;" } } as Routine;
    expect(await probes.check(watching, { manual: false })).toEqual({});
    output = "";
    expect(await probes.check(watching, { manual: false })).toEqual({});
    output = "1 open order";
    const again = await probes.check(watching, { manual: false });
    expect(again.run?.prompt).toContain("1 open order");
    expect(again.run?.prompt).not.toContain("3 open orders");
  });
});

describe("a posting script check", () => {
  it("starts a run that carries the output as returned, even when it is the same as last time", async () => {
    const probes = probesReturning(() => ({ outcome: "returned", output: "BTC 97,000\nETH 3,400" }));
    for (const id of ["run-1", "run-2"]) {
      const result = await probes.check(posting, { manual: false });
      expect(result.run?.post).toBe("BTC 97,000\nETH 3,400");
      probes.settled({ id, status: "completed", checkKey: result.run!.key } as never);
    }
  });

  it("holds the next read while a run is in flight", async () => {
    const probes = probesReturning(() => ({ outcome: "returned", output: "news" }));
    expect((await probes.check(posting, { manual: false })).run?.post).toBe("news");
    expect(await probes.check(posting, { manual: false })).toEqual({ held: true });
  });

  it("is quiet when the script returned nothing", async () => {
    expect(await probesReturning(() => ({ outcome: "returned", output: "" })).check(posting, { manual: false })).toEqual({});
  });

  it("wakes the bot with the error when the script fails, and posts nothing", async () => {
    const { run } = await probesReturning(() => ({ outcome: "failed", said: "The shop's page has no prices." })).check(posting, { manual: false });
    expect(run).not.toHaveProperty("post");
    expect(run?.prompt).toContain("The shop's page has no prices.");
  });

  it("tells the bot that mends it that it posts by itself, and how to save it so that it still does", async () => {
    const saving = { ...posting, probe: { ...postingProbe, saveTo: "reports/prices.md" } } as Routine;
    const { run } = await probesReturning(() => ({ outcome: "failed", said: "No prices." })).check(saving, { manual: false });
    expect(run?.prompt).toContain("posts what it returns in the chat itself");
    expect(run?.prompt).toContain('check {"kind":"script","post":true,"save_to":"reports/prices.md","code":"..."}');
  });
});

describe("a run with a post", () => {
  function manager(options: Partial<RoutineManagerOptions> = {}, post = "Line one\n\nLine two") {
    let now = START;
    const startTurn = vi.fn(async () => {});
    const contexts: RoutineCheckContext[] = [];
    const checks: RoutineChecks = { check: async (_routine, context) => { contexts.push(context); return { run: { key: "prb-k", prompt: "p", post } }; }, release: () => {}, settled: () => {} };
    const file = join(tempDir(), "routines.json");
    const routines = new RoutineManager({
      file, now: () => now, botState: () => "ready",
      createTask: () => ({ threadId: "thread-1" }), startTurn, checks, ...options,
    });
    const routine = routines.create({ name: "Prices", prompt: "p", botId: "b", schedule: { type: "interval", everyMinutes: 60, anchorAt: START + HOUR }, probe: { kind: "script", url: "", code: "return report;" } });
    return {
      routines, startTurn, contexts, routine, file, now: () => now,
      async hour() { now += CHECK_BOOT_HOLD_MS + HOUR; await routines.tick(); await settle(); },
    };
  }

  it("posts the text as the reply and completes with no AI turn", async () => {
    const posts: string[] = [];
    const h = manager({ postReply: (_botId, threadId, text, run) => { posts.push(`${threadId}|${text}|${run.status}`); } });
    await h.hour();
    expect(posts).toEqual(["thread-1|Line one\n\nLine two|completed"]);
    expect(h.startTurn).not.toHaveBeenCalled();
    expect(h.routines.listRuns()[0]).toMatchObject({ status: "completed", output: "Line one\n\nLine two" });
  });

  it("fails a run whose text a restart lost, with no AI turn", async () => {
    const h = manager({ postReply: () => {} });
    await h.hour();
    h.routines.close();
    const saved = JSON.parse(readFileSync(h.file, "utf8")) as { runs: RoutineRun[] };
    Object.assign(saved.runs[0]!, { status: "running", output: undefined, finishedAt: undefined });
    writeFileSync(h.file, JSON.stringify(saved));
    let now = h.now();
    const startTurn = vi.fn(async () => {});
    const restarted = new RoutineManager({ file: h.file, now: () => now, botState: () => "ready", createTask: () => ({ threadId: "thread-2" }), startTurn, postReply: () => {} });
    now += 60_000;
    await restarted.tick();
    await settle();
    expect(startTurn).not.toHaveBeenCalled();
    expect(restarted.listRuns().find((run) => run.id === saved.runs[0]!.id)).toMatchObject({ status: "failed", error: ROUTINE_RESTARTED });
    restarted.close();
  });

  it("tells the check a test run is one", async () => {
    const h = manager({ postReply: () => {} });
    h.routines.runNow(h.routine.id, undefined, true);
    await h.hour();
    expect(h.contexts.filter((context) => context.dryRun)).toEqual([expect.objectContaining({ manual: true })]);
  });

  it("fails with a clear message when the server cannot post", async () => {
    const h = manager();
    await h.hour();
    expect(h.startTurn).not.toHaveBeenCalled();
    expect(h.routines.listRuns()[0]).toMatchObject({ status: "failed", error: expect.stringMatching(/cannot post a script's output/) });
  });
});

describe("the checks' daily AI runs", () => {
  it("never counts a script-only run", () => {
    const runs = (scriptOnly: boolean) => Array.from({ length: 30 }, (_, i) => ({ routineId: "r1", checkKey: `prb-${i}`, manual: false, createdAt: START - i * 30 * 60_000, ...(scriptOnly ? { scriptOnly: true } : {}) }) as RoutineRun);
    expect(checkRunsLeft(runs(true), "r1", START)).toBe(CHECK_RUNS_PER_DAY);
    expect(checkRunsLeft(runs(false), "r1", START)).toBe(0);
  });
});
