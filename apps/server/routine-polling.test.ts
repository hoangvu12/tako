import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { CHECK_BOOT_HOLD_MS } from "./routine-check-pacing.ts";
import { continuityCarry } from "./routine-execution.ts";
import { createRoutineProbes, sectionOf, withProbes } from "./routine-probe.ts";
import { cleanProbe } from "./routine-quiet.ts";
import { RoutineManager, type RoutineRun } from "./routines.ts";
import type { PublicPage } from "./wait-probes.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const START = new Date(2026, 10, 20, 9, 0, 0).getTime();
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const tempDir = () => { const dir = mkdtempSync(join(tmpdir(), "tako-polling-")); dirs.push(dir); return dir; };
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

function polling(read: (tick: number) => { output?: string; page?: string; error?: string }) {
  const dir = tempDir();
  let now = START;
  let tick = 0;
  const prompts: string[] = [];
  const page = async (url: string): Promise<PublicPage> => {
    const found = read(tick);
    return found.error ? { ok: false, error: found.error, refused: false } as never : { ok: true, url: new URL(url), headers: {}, body: Buffer.from(found.page ?? "") };
  };
  const probes = createRoutineProbes({
    rules: () => ({ askFirst: [], neverAsk: [] }),
    dataDir: dir, now: () => now, fetch: page,
    script: async () => ({ outcome: "returned", output: read(tick).output ?? "" }),
  });
  let thread = 0;
  const manager = new RoutineManager({
    file: join(dir, "routines.json"), now: () => now, botState: () => "ready",
    createTask: () => ({ threadId: `thread-${++thread}` }),
    startTurn: async (_botId, _threadId, text) => { prompts.push(String(text)); },
    checks: withProbes(undefined, probes),
  });
  const finishRuns = () => {
    for (const run of manager.listRuns().filter((one) => one.status === "running")) {
      manager.handleRuntimeEvent({ eventId: `done-${run.id}`, provider: "fake", threadId: run.threadId!, createdAt: new Date(now).toISOString(), type: "turn.completed", ok: true } as never);
    }
  };
  return {
    manager, prompts,
    /** One scheduled hour: the check, then any run it started answers. */
    async hour() { now += HOUR; tick++; await manager.tick(); await settle(); finishRuns(); await settle(); },
    boot() { now += CHECK_BOOT_HOLD_MS; },
  };
}

describe("a polling routine with a plain check", () => {
  it("over 24 hourly checks with 2 changes makes exactly 2 model calls", async () => {
    const changesAt = new Set([7, 18]);
    let version = 0;
    const h = polling((tick) => { if (changesAt.has(tick)) version++; return { output: `last message id: ${100 + version}` }; });
    h.manager.create({ name: "Telegram watch", prompt: "Tell me about new messages in the group.", botId: "b", continuity: true,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: START + HOUR }, probe: { kind: "script", url: "", code: "return last;" } });
    h.boot();
    for (let hour = 0; hour < 24; hour++) await h.hour();
    expect(h.prompts).toHaveLength(2);
    expect(h.prompts[0]).toContain("last message id: 101");
    expect(h.prompts[0]).toContain("What it returned last time");
    expect(h.prompts[0]).toContain("last message id: 100");
    expect(h.prompts[1]).toContain("last message id: 102");
  });

  it("watches only the part a selector names", async () => {
    const h = polling((tick) => ({ page: `<html><p>ad ${tick}</p><div id="status" class="x"><b>Status:</b> ${tick < 4 ? "pending" : "shipped"}</div></html>` }));
    h.manager.create({ name: "Order", prompt: "Tell me when the order status changes.", botId: "b",
      schedule: { type: "interval", everyMinutes: 60, anchorAt: START + HOUR }, probe: { kind: "page", url: "https://shop.example/order", selector: "#status" } });
    h.boot();
    for (let hour = 0; hour < 8; hour++) await h.hour();
    expect(h.prompts).toHaveLength(1);
    expect(h.prompts[0]).toContain("shipped");
  });
});

describe("check parts", () => {
  it("finds the element a selector names, nested tags included", () => {
    const html = `<div class="a"><div id="inner">x <div>y</div> z</div></div><span class="price big">9.99</span><img class="price">`;
    expect(sectionOf(html, "#inner")).toBe("x <div>y</div> z");
    expect(sectionOf(html, "span.price")).toBe("9.99");
    expect(sectionOf(html, ".a")).toBe(`<div id="inner">x <div>y</div> z</div>`);
    expect(sectionOf(html, "#missing")).toBeNull();
  });

  it("cleans a script or selector probe and refuses a bad one", () => {
    expect(cleanProbe({ kind: "script", code: "  return 1;  " })).toEqual({ kind: "script", url: "", code: "return 1;" });
    expect(cleanProbe({ kind: "page", url: "https://a.example/", selector: "div.status" })).toEqual({ kind: "page", url: "https://a.example/", selector: "div.status" });
    expect(() => cleanProbe({ kind: "script", code: " " })).toThrow(/its code/);
    expect(() => cleanProbe({ kind: "feed", url: "https://a.example/", selector: "#x" })).toThrow(/only to a page/);
    expect(() => cleanProbe({ kind: "page", url: "https://a.example/", selector: "div > p" })).toThrow(/selector/);
  });
});

describe("continuity", () => {
  it("carries the last real run that said something, not a quiet one or a test", () => {
    const base = { routineId: "r", botId: "b", target: "bot", runOn: "here", status: "completed" } as const;
    const runs = [
      { ...base, id: "1", output: "3 new orders: A, B, C", finishedAt: 1, createdAt: 1 },
      { ...base, id: "2", output: "All quiet", report: { state: "quiet" }, finishedAt: 2, createdAt: 2 },
      { ...base, id: "4", output: "Would send: order A", dryRun: true, finishedAt: 4, createdAt: 4 },
    ] as unknown as RoutineRun[];
    const carry = continuityCarry({ ...base, id: "3", createdAt: 3 } as unknown as RoutineRun, [{ id: "r", continuity: true }], runs);
    expect(carry?.output).toBe("3 new orders: A, B, C");
  });
});
