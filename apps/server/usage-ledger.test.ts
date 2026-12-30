import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { removeTempDir } from "./testing/cleanup.ts";
import {
  appendUsage,
  flushUsageLedger,
  readUsage,
  readUsageAsync,
  usageFileFor,
  type UsageRow,
} from "./usage-ledger.ts";

vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return { ...real, readFile: async (path: string, encoding: BufferEncoding) => readFileSync(path, encoding) };
});

beforeEach(() => { vi.stubEnv("TZ", "UTC"); });
afterEach(() => { vi.unstubAllEnvs(); });

function row(overrides: Partial<UsageRow> = {}): Omit<UsageRow, "at"> & { at?: string } {
  return {
    botId: "b1",
    botName: "Scout",
    threadId: "t1",
    instanceId: "claude",
    driverKind: "claudeAgent",
    model: "claude-sonnet-5",
    input: 1200,
    output: 300,
    cachedInput: 900,
    costUsd: 0.012,
    trigger: { kind: "user", label: "Ada's laptop" },
    ...overrides,
  };
}

describe("usage ledger files", () => {
  let dataDir: string;
  beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "tako-usage-")); });
  afterEach(async () => { await removeTempDir(dataDir); });

  it("appends one private row per turn into the month's file and reads it back in order", async () => {
    appendUsage(dataDir, row({ at: "2026-09-03T10:00:00.000Z" }));
    appendUsage(dataDir, row({ at: "2026-09-03T11:00:00.000Z", botId: "b2", botName: "Clerk", costUsd: null }));
    appendUsage(dataDir, row({ at: "2026-10-01T00:00:00.000Z", botId: "b3", botName: "Later" }));
    await flushUsageLedger(dataDir);
    const september = usageFileFor(dataDir, new Date("2026-09-15T00:00:00Z"));
    expect(september.endsWith(join("usage", "2026-09.jsonl"))).toBe(true);
    expect(readFileSync(september, "utf8").trim().split("\n")).toHaveLength(2);
    if (process.platform !== "win32") {
      expect(statSync(september).mode & 0o777).toBe(0o600);
      expect(statSync(join(dataDir, "usage")).mode & 0o777).toBe(0o700);
    }
    const rows = readUsage(dataDir, { from: new Date("2026-09-01T00:00:00Z"), to: new Date("2026-10-31T23:59:59Z") });
    expect(rows.map((r) => r.botId)).toEqual(["b1", "b2", "b3"]);
    expect(rows[1]!.costUsd).toBeNull();
    expect(rows[0]!.costSource).toBe("reported");
    expect(rows[1]).not.toHaveProperty("costSource");
  });

  it("stores an estimate as such, and drops a label that has no cost behind it", async () => {
    appendUsage(dataDir, row({ at: "2026-09-03T10:00:00.000Z", costUsd: 0.25, costSource: "estimated" }));
    appendUsage(dataDir, row({ at: "2026-09-03T11:00:00.000Z", costUsd: null, costSource: "estimated" }));
    await flushUsageLedger(dataDir);
    const rows = readUsage(dataDir, { from: new Date("2026-09-01T00:00:00Z"), to: new Date("2026-09-30T23:59:59Z") });
    expect(rows[0]).toMatchObject({ costUsd: 0.25, costSource: "estimated" });
    expect(rows[1]!.costUsd).toBeNull();
    expect(rows[1]).not.toHaveProperty("costSource");
  });

  it("filters by time, skips torn lines and foreign rows, and never stores a negative or fractional token", async () => {
    appendUsage(dataDir, row({ at: "2026-09-03T10:00:00.000Z", input: -5, output: 12.7, cachedInput: Number.NaN, costUsd: -1 }));
    await flushUsageLedger(dataDir);
    const file = usageFileFor(dataDir, new Date("2026-09-03T00:00:00Z"));
    writeFileSync(file, readFileSync(file, "utf8") + '{"at":"2026-09-04T00:00:00.000Z","botId":"x"' + "\n" + JSON.stringify({ unrelated: true }) + "\n", { flag: "w" });
    const rows = readUsage(dataDir, { from: new Date("2026-09-01T00:00:00Z"), to: new Date("2026-09-30T23:59:59Z") });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ input: 0, output: 12, cachedInput: 0, costUsd: null });
    expect(readUsage(dataDir, { from: new Date("2026-09-04T00:00:00Z"), to: new Date("2026-09-30T23:59:59Z") })).toHaveLength(0);
  });

  it("reads the same rows asynchronously, letting other work run while it parses a long month", async () => {
    mkdirSync(join(dataDir, "usage"));
    const month = (key: string, start: number, count: number) => {
      const lines: string[] = [];
      for (let index = 0; index < count; index += 1) {
        const at = new Date(start + index * 60_000).toISOString();
        lines.push(index % 997 === 0 ? '{"at":"torn' : index % 1_009 === 0 ? "" : index % 1_013 === 0 ? JSON.stringify({ at }) :
          JSON.stringify({ ...row({ botId: `b${index % 7}`, costUsd: index % 5 ? index / 1_000 : null }), at }));
      }
      writeFileSync(join(dataDir, "usage", `${key}.jsonl`), lines.join("\n") + "\n");
    };
    month("2026-09", Date.parse("2026-09-01T00:00:00Z"), 20_000);
    month("2026-10", Date.parse("2026-10-01T00:00:00Z"), 3_000);
    const range = { from: new Date("2026-09-05T00:00:00Z"), to: new Date("2026-11-30T23:59:59Z") };

    let turns = 0, reading = true;
    const tick = () => { turns += 1; if (reading) setImmediate(tick); };
    setImmediate(tick);
    const rows = await readUsageAsync(dataDir, range);
    reading = false;

    expect(rows.length).toBeGreaterThan(16_000);
    expect(rows).toEqual(readUsage(dataDir, range));
    expect(turns).toBeGreaterThanOrEqual(10);
    expect(await readUsageAsync(join(dataDir, "missing"), range)).toEqual([]);
  });

  it("keeps a full disk or a missing directory from failing the turn", async () => {
    appendUsage(join(dataDir, "missing-file-as-dir"), row());
    writeFileSync(join(dataDir, "blocked"), "not a directory");
    appendUsage(join(dataDir, "blocked"), row());
    await expect(flushUsageLedger(join(dataDir, "blocked"))).resolves.toBeUndefined();
    expect(existsSync(join(dataDir, "blocked", "usage"))).toBe(false);
  });
});

