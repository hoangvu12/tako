import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { StorageCleanResult, StorageReport } from "../../../packages/shared/storage-api.ts";
import { PASS, type RouteContext } from "../routes/table.ts";
import { createStorageHost } from "./storage-host.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function call(handler: ReturnType<typeof createStorageHost>["routes"], method: string, path: string) {
  let answer: { status: number; body: unknown } | null = null;
  const ctx = { method, path, res: { setHeader() {} }, json: (_res: unknown, status: number, body: unknown) => { answer = { status, body }; } } as unknown as RouteContext;
  return handler(ctx).then((result) => (result === PASS ? PASS : answer!));
}

describe("the storage routes", () => {
  it("report what is using the disk, and a clean frees the caches, empties the bot computers' and keeps the rest", async () => {
    const home = mkdtempSync(join(tmpdir(), "tako-storage-host-"));
    roots.push(home);
    const dataDir = join(home, ".tako");
    mkdirSync(join(home, ".npm", "_cacache"), { recursive: true });
    writeFileSync(join(home, ".npm", "_cacache", "blob"), Buffer.alloc(256 * 1024, 1));
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, "messages.db"), "chats");
    const cleanComputers = vi.fn(async () => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const host = createStorageHost({ plan: { dataDir, home, systemTemp: join(home, "tmp") }, cleanComputers });

    expect(await call(host.routes, "GET", "/api/bots")).toBe(PASS);
    const report = await call(host.routes, "GET", "/api/storage") as { status: number; body: StorageReport };
    expect(report.status).toBe(200);
    expect(report.body.cleanableBytes).toBeGreaterThanOrEqual(256 * 1024);
    expect(typeof report.body.almostFull).toBe("boolean");

    host.onPressure();
    const cleaned = await call(host.routes, "POST", "/api/storage/clean") as { status: number; body: StorageCleanResult };
    expect(cleaned.status).toBe(200);
    expect(cleanComputers).toHaveBeenCalledTimes(1);
    expect(existsSync(join(home, ".npm", "_cacache", "blob"))).toBe(false);
    expect(existsSync(join(dataDir, "messages.db"))).toBe(true);
    expect(cleaned.body.storage.cleanableBytes).toBe(0);
    expect((await call(host.routes, "DELETE", "/api/storage") as { status: number }).status).toBe(405);
    log.mockRestore();
  });
});

describe("two cleans the person asks for at once", () => {
  it("empty the bot computers once, and both wait for it", async () => {
    const home = mkdtempSync(join(tmpdir(), "tako-storage-host-"));
    roots.push(home);
    const dataDir = join(home, ".tako");
    mkdirSync(dataDir, { recursive: true });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    let emptied = 0;
    const cleanComputers = async () => { await new Promise((resolve) => setImmediate(resolve)); emptied++; };
    const host = createStorageHost({ plan: { dataDir, home, systemTemp: join(home, "tmp") }, cleanComputers });
    const post = async () => ({ status: (await call(host.routes, "POST", "/api/storage/clean") as { status: number }).status, emptied });
    expect(await Promise.all([post(), post()])).toEqual([{ status: 200, emptied: 1 }, { status: 200, emptied: 1 }]);
    log.mockRestore();
  });
});

describe("the automatic clean and the report", () => {
  it("cleans by itself only when the disk is really short, and keeps a report a few minutes until a clean", async () => {
    const home = mkdtempSync(join(tmpdir(), "tako-storage-host-"));
    roots.push(home);
    const dataDir = join(home, ".tako");
    const blob = join(home, ".npm", "_cacache", "blob");
    mkdirSync(join(home, ".npm", "_cacache"), { recursive: true });
    writeFileSync(blob, Buffer.alloc(64 * 1024, 1));
    mkdirSync(dataDir, { recursive: true });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    let clock = 1_000_000;
    const GIB = 1024 ** 3;
    let disk = { totalBytes: 320 * GIB, freeBytes: 16 * GIB, usedPercent: 95 };
    const host = createStorageHost({ plan: { dataDir, home, systemTemp: join(home, "tmp") }, cleanComputers: async () => {}, disk: () => disk, now: () => clock });
    await host.watch();
    expect(existsSync(blob)).toBe(true);
    disk = { totalBytes: 20 * GIB, freeBytes: GIB / 2, usedPercent: 98 };
    await host.watch();
    expect(existsSync(blob)).toBe(false);
    writeFileSync(blob, Buffer.alloc(64 * 1024, 1));
    const first = await call(host.routes, "GET", "/api/storage") as { body: StorageReport };
    rmSync(blob);
    clock += 60_000;
    expect(((await call(host.routes, "GET", "/api/storage")) as { body: StorageReport }).body).toBe(first.body);
    clock += 5 * 60_000;
    expect(((await call(host.routes, "GET", "/api/storage")) as { body: StorageReport }).body.cleanableBytes).toBe(0);
    writeFileSync(join(home, ".npm", "_cacache", "again"), Buffer.alloc(64 * 1024, 1));
    clock += 6 * 60_000;
    const before = (await call(host.routes, "GET", "/api/storage")) as { body: StorageReport };
    expect(before.body.cleanableBytes).toBeGreaterThan(0);
    const after = (await call(host.routes, "POST", "/api/storage/clean")) as { body: StorageCleanResult };
    expect(after.body.storage.cleanableBytes).toBe(0);
    expect(((await call(host.routes, "GET", "/api/storage")) as { body: StorageReport }).body.cleanableBytes).toBe(0);
    log.mockRestore();
  });
});
