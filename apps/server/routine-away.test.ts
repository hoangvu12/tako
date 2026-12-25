import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { RoutineManager, type RoutineManagerOptions } from "./routines.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const START = Date.parse("2026-10-30T06:00:00Z");
const settled = () => new Promise((resolve) => setImmediate(resolve));
const HOUR = 60 * 60_000;

function harness(file?: string) {
  let now = START;
  let task = 0;
  const started: string[] = [];
  if (!file) {
    const dir = mkdtempSync(join(tmpdir(), "tako-routine-away-"));
    dirs.push(dir);
    file = join(dir, "routines.json");
  }
  const options: RoutineManagerOptions = {
    file, now: () => now, emit: () => {}, botState: () => "ready", goalState: () => "ready",
    createTask: () => ({ threadId: `thread-${++task}` }),
    startTurn: async (_botId, threadId) => { started.push(threadId); },
  };
  const manager = new RoutineManager(options);
  const hourly = (name: string, enabled = true) => manager.create({ name, prompt: `Do ${name}`, botId: "milo-1", enabled,
    schedule: { type: "interval", everyMinutes: 60, anchorAt: START + HOUR } });
  const routine = (id: string) => manager.listRoutines().find((candidate) => candidate.id === id)!;
  return { manager, file, started, hourly, routine, setNow: (at: number) => { now = at; }};
}

describe("routines pause while the person is away, and come back when they say so", () => {
  it("turns off every routine that is on and cancels its queued run; nothing runs while it waits", async () => {
    const h = harness();
    const daily = h.hourly("Clarity export"), offAlready = h.hourly("Weekly digest", false);
    const queued = h.manager.runNow(daily.id)!;

    h.manager.pauseAll("away");
    expect(h.routine(daily.id)).toMatchObject({ enabled: false, pausedAway: true, nextRunAt: null });
    expect(h.routine(offAlready.id).pausedAway).toBeUndefined();
    expect(h.manager.listRuns().find((run) => run.id === queued.id)).toMatchObject({ status: "cancelled", error: "The routine was paused before this run started" });

    h.setNow(START + 5 * HOUR);
    await settled();
    await h.manager.tick();
    expect(h.started).toEqual([]);
  });

  it("turns them back on from now, without the runs they skipped, also after a restart", async () => {
    const h = harness();
    const daily = h.hourly("Clarity export");
    h.manager.pauseAll("away");
    const again = harness(h.file);
    again.setNow(START + 5 * HOUR + 10 * 60_000);
    again.manager.endAway("resume");
    expect(again.routine(daily.id)).toMatchObject({ enabled: true, nextRunAt: START + 6 * HOUR });
    await settled();
    await again.manager.tick();
    expect(again.started).toEqual([]);
    again.setNow(START + 6 * HOUR);
    await again.manager.tick();
    expect(again.started).toHaveLength(1);
  });

  it("turns a routine that waits for the AI's limit back on, though nobody knows yet when that is", () => {
    const h = harness();
    const waits = h.manager.create({ name: "Finish the report", prompt: "Finish it", botId: "milo-1", schedule: { type: "limit_reset", engine: "claude" } });
    h.manager.pauseAll("away");
    h.manager.endAway("resume");
    expect(h.routine(waits.id).enabled).toBe(true);
  });

  it("counts as a change to the routine, so an older proposal to change it no longer fits", () => {
    const h = harness();
    const daily = h.hourly("Clarity export");
    h.manager.pauseAll("away");
    const paused = h.routine(daily.id).updatedAt;
    expect(paused).toBeGreaterThan(daily.updatedAt);
    h.manager.endAway("resume");
    expect(h.routine(daily.id).updatedAt).toBeGreaterThan(paused);
  });

  it("leaves alone what the person turned on or off by hand, and what was off before", () => {
    const h = harness();
    const turnedOff = h.hourly("Inbox sweep"), offBefore = h.hourly("Old report", false);
    h.manager.pauseAll("away");
    h.manager.update(turnedOff.id, { enabled: false });
    h.manager.endAway("resume");
    expect([turnedOff.id, offBefore.id].map((id) => h.routine(id).enabled)).toEqual([false, false]);
  });

  it("leaves a one-time run whose time passed while it waited over, never late", () => {
    const h = harness();
    const once = h.manager.create({ name: "Send the recap", prompt: "Send it", botId: "milo-1", schedule: { type: "once", at: START + HOUR } });
    h.manager.pauseAll("away");
    h.setNow(START + 3 * HOUR);
    h.manager.endAway("resume");
    expect(h.routine(once.id)).toMatchObject({ enabled: false, nextRunAt: null });
  });
});
