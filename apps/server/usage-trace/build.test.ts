import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import type { TraceTurn } from "../../../packages/shared/usage-trace.ts";
import { monthKey, type UsageRow } from "../usage-ledger.ts";
import { ledgerRows } from "./ledger.ts";
import { createTraceService } from "./service.ts";
import { appendSpans, flushSpans, type SpanRecord } from "./spans.ts";

const T0 = Date.UTC(2026, 9, 22, 9, 0, 0);
const iso = (ms: number) => new Date(T0 + ms).toISOString();

function row(fields: Partial<UsageRow> & Pick<UsageRow, "threadId" | "botId">): UsageRow {
  return {
    at: iso(10_000), botName: fields.botId[0]!.toUpperCase() + fields.botId.slice(1), instanceId: "claude", driverKind: "claude",
    model: "claude-sonnet-5-5", input: 1_000, output: 100, cachedInput: 600, costUsd: 0.1, costSource: "reported", trigger: { kind: "owner" },
    ...fields,
  };
}
const timed = (threadId: string, botId: string, turnId: string, start: number, end: number, extra: Partial<UsageRow> = {}) =>
  row({ threadId, botId, turnId, startedAt: iso(start), endedAt: iso(end), at: iso(end), steps: 1, tools: 0, toolErrors: 0, usageStatus: "complete", ...extra });
const tool = (threadId: string, turnId: string, id: string, name: string, start: number, end: number, status: "ok" | "error" = "ok"): SpanRecord =>
  ({ kind: "tool", id: `${threadId}:${turnId}:${id}`, threadId, turnId, name, startedAt: T0 + start, endedAt: T0 + end, status, timedBy: "engine" });
const step = (threadId: string, turnId: string, n: number, start: number, end: number, output = 10): SpanRecord =>
  ({ kind: "step", id: `${threadId}:${turnId}:step-${n}`, threadId, turnId, startedAt: T0 + start, endedAt: T0 + end, tokens: { input: 100, cachedInput: 0, output } });

describe("trace service", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

  it("reads only the ledger lines added since the last read, once, however many requests overlap", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "tako-trace-ledger-"));
    dirs.push(dataDir);
    mkdirSync(join(dataDir, "usage"), { recursive: true });
    const ledger = join(dataDir, "usage", `${monthKey(new Date(T0))}.jsonl`);
    const add = (n: number) => { for (let index = 0; index < n; index += 1) appendFileSync(ledger, JSON.stringify(timed(`t-${Math.random()}`, "bot", "x", 0, 10)) + "\n"); };
    const range: [string, number, number] = [dataDir, T0 - 60_000, T0 + 60_000];
    add(3);
    expect(await ledgerRows(...range)).toHaveLength(3);
    add(2);
    appendFileSync(ledger, '{"half a line');
    const [first, second] = await Promise.all([ledgerRows(...range), ledgerRows(...range)]);
    expect([first.length, second.length]).toEqual([5, 5]);
    appendFileSync(ledger, '", "x": 1}\n');
    add(1);
    expect(await ledgerRows(...range)).toHaveLength(6);
  });

  it("builds a 500-span trace from disk in well under 100 ms and pages the runs list", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "tako-trace-service-"));
    dirs.push(dataDir);
    const now = Date.UTC(2026, 9, 22, 12, 0, 0);
    mkdirSync(join(dataDir, "usage"), { recursive: true });
    const ledger = join(dataDir, "usage", `${monthKey(new Date(T0))}.jsonl`);
    for (let index = 0; index < 400; index += 1) appendFileSync(ledger, JSON.stringify(timed(`noise-${index}`, "other", "n", index * 10, index * 10 + 5)) + "\n");
    appendFileSync(ledger, JSON.stringify(timed("chief", "chief", "c1", 0, 600_000, { tools: 1, trigger: { kind: "user", label: "Ada" } })) + "\n");
    appendFileSync(ledger, JSON.stringify(timed("worker", "worker", "w1", 1_000, 590_000, { parent: { threadId: "chief", turnId: "c1" }, tools: 249, steps: 250 })) + "\n");
    const spans: SpanRecord[] = [];
    for (let index = 0; index < 250; index += 1) {
      spans.push(step("worker", "w1", index, 1_000 + index * 2_000, 2_000 + index * 2_000));
      spans.push(tool("worker", "w1", `t${index}`, "mcp__computer__click", 2_000 + index * 2_000, 3_000 + index * 2_000));
    }
    appendSpans(dataDir, spans, true);
    await flushSpans(dataDir);
    const service = createTraceService({
      dataDir, recorder: { liveTurns: () => [] }, liveBot: () => null, now: () => now,
      messages: (threadId) => threadId === "chief" ? [{ id: "m1", role: "user", kind: "text", text: "Tidy the  CRM\nplease", at: T0 - 100 }] : [],
    });
    const range = { from: new Date(Date.UTC(2026, 9, 22)), to: new Date(now) };
    const page = await service.list(range, { offset: 0, limit: 50 });
    expect(page.roots).toHaveLength(50);
    expect(page.next).toBe(50);
    expect(page.totals.tools).toBe(250);
    const begin = performance.now();
    const detail = await service.detail("worker~w1", T0);
    const ms = performance.now() - begin;
    console.log(`trace service: 500-span trace built from disk in ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(100);
    expect(detail!.root).toMatchObject({ id: "chief~c1", title: "Tidy the CRM please", tools: 250 });
    const worker = detail!.turns[0]!.children.find((node): node is TraceTurn => node.kind === "turn")!;
    expect(worker.children.map((node) => node.kind)).toEqual(["step", "group"]);
    expect(worker.children[1]).toMatchObject({ icon: "computer", count: 250 });
  });
});
