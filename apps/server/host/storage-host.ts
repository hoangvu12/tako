import { statfsSync } from "node:fs";
import { cleanRegenerable, diskNumbers, FULL_FREE_BYTES, storageReport, type CleanPlan } from "../disk-clean.ts";
import type { DiskNumbers, StorageReport } from "../../../packages/shared/storage-api.ts";
import { refillReserve, reserveStatus } from "../disk-room.ts";
import { PASS, type RouteContext, type RouteHandler } from "../routes/table.ts";

const MIB = 1024 * 1024;
const WATCH_EVERY_MS = 60_000;
const AUTO_CLEAN_EVERY_MS = 10 * 60_000;
const REPORT_FRESH_MS = 5 * 60_000;

export interface StorageHostDeps {
  plan: CleanPlan;
  cleanComputers: () => Promise<void>;
  disk?: () => DiskNumbers;
  now?: () => number;
}
type Cleaned = Awaited<ReturnType<typeof cleanRegenerable>>;

export function createStorageHost(deps: StorageHostDeps) {
  const now = deps.now ?? Date.now;
  let running: Promise<Cleaned> | null = null;
  let emptyingComputers: Promise<void> | null = null;
  let cleanedAt = 0;
  let cached: { at: number; report: Promise<StorageReport> } | null = null;

  function clean(reason: "pressure" | "almostFull" | "person"): Promise<Cleaned> {
    running ??= (async () => {
      const result = await cleanRegenerable(deps.plan);
      cleanedAt = now(); cached = null;
      if (result.freedBytes > 0 || reason !== "almostFull") {
        const kinds = result.kinds.map((k) => `${k.kind} ${Math.round(k.bytes / MIB)} MiB`).join(", ") || "nothing to clear";
        console.log(`[disk-clean] ${reason}: freed ${Math.round(result.freedBytes / MIB)} MiB (${kinds})`);
      }
      await refillReserve();
      return result;
    })().finally(() => { running = null; });
    return running;
  }
  const report = (): Promise<StorageReport> => {
    if (!cached || now() - cached.at > REPORT_FRESH_MS) {
      const fresh = { at: now(), report: storageReport(deps.plan) };
      fresh.report.catch(() => { if (cached === fresh) cached = null; });
      cached = fresh;
    }
    return cached.report;
  };
  const quietly = (work: Promise<unknown>) => void work.catch((error) => console.warn("[disk-clean] failed:", error));

  async function watch(): Promise<void> {
    await refillReserve();
    const reserve = reserveStatus();
    const short = (deps.disk ?? (() => diskNumbers(statfsSync(deps.plan.dataDir))))().freeBytes < FULL_FREE_BYTES || (reserve !== null && reserve.reserveBytes < reserve.targetBytes);
    if (short && now() - cleanedAt > AUTO_CLEAN_EVERY_MS) await clean("almostFull");
  }

  const routes: RouteHandler = async ({ res, path, method, json }: RouteContext): Promise<typeof PASS | void> => {
    if (path !== "/api/storage" && path !== "/api/storage/clean") return PASS;
    res.setHeader("cache-control", "no-store");
    if (path === "/api/storage" && method === "GET") { json(res, 200, await report()); return; }
    if (path === "/api/storage/clean" && method === "POST") {
      const cleaned = await clean("person");
      emptyingComputers ??= deps.cleanComputers().finally(() => { emptyingComputers = null; });
      await emptyingComputers;
      json(res, 200, { freedBytes: cleaned.freedBytes, storage: await report() });
      return;
    }
    json(res, 405, { error: "method not allowed" });
  };

  return {
    routes,
    watch,
    onPressure: () => quietly(clean("pressure")),
    start(): void {
      setTimeout(() => quietly(watch()), 5_000).unref();
      setInterval(() => quietly(watch()), WATCH_EVERY_MS).unref();
    },
  };
}
