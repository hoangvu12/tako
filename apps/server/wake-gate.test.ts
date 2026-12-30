import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { RoutineManager } from "./routines.ts";
import { WakeGate } from "./wake-gate.ts";

const dirs: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("routines due while the computer slept", () => {
  it("wait until the network is back after a wake, then each runs once", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tako-wake-gate-"));
    dirs.push(dir);
    const start = Date.parse("2026-09-13T08:00:00Z");
    let now = start;
    const started: string[] = [];
    const gate = new WakeGate({ onRelease: () => manager.lookAgain() });
    const manager: RoutineManager = new RoutineManager({
      file: join(dir, "routines.json"),
      now: () => now,
      botState: () => "ready",
      createTask: () => ({ threadId: `thread-${started.length + 1}` }),
      startTurn: async (_botId, threadId) => { started.push(threadId); },
      heldAfterWake: () => gate.held(),
    });
    manager.create({ name: "Hourly digest", prompt: "Summarise", botId: "milo-1", schedule: { type: "interval", everyMinutes: 60, anchorAt: start + 60_000 } });

    gate.note("suspend");
    now = start + 5 * 60 * 60_000;
    gate.note("resume");
    await manager.tick();
    await manager.tick();
    expect(started).toEqual([]);
    expect(manager.listRuns()).toEqual([]);

    gate.note("online");
    await manager.tick();
    await manager.tick();
    expect(started).toHaveLength(1);
    expect(manager.listRuns()).toHaveLength(1);
    gate.stop();
    manager.close();
  });
});
