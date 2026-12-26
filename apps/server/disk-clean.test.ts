import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { cleanRegenerable, diskNumbers, isAlmostFull, storageReport } from "./disk-clean.ts";

const roots: string[] = [];
const HOUR = 3_600_000;
function bytes(path: string, size = 64 * 1024, ageMs = 0): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, Buffer.alloc(size, 1));
  age(path, ageMs);
  return path;
}
function age(path: string, ageMs: number): void {
  const at = new Date(Date.now() - ageMs);
  utimesSync(path, at, at);
}
/** A folder whose every entry, itself included, was last changed `ageMs` ago. */
function oldFolder(folder: string, files: string[], ageMs: number): string[] {
  const made = files.map((name) => bytes(join(folder, name), 64 * 1024, ageMs));
  for (const file of made) for (let dir = dirname(file); dir.startsWith(folder); dir = dirname(dir)) age(dir, ageMs);
  return made;
}
/** A home with the app's data folder in it, and everything a full disk held. */
function machine() {
  const home = mkdtempSync(join(tmpdir(), "tako-disk-clean-"));
  roots.push(home);
  const dataDir = join(home, ".tako"), browsers = join(dataDir, "agent-browser-profiles");
  const files = {
    npm: bytes(join(home, ".npm", "_cacache", "content-v2", "blob")),
    pip: bytes(join(home, ".cache", "pip", "http", "wheel")),
    npx: bytes(join(home, ".npm", "_npx", "abc", "node_modules", "server.js")),
    uv: bytes(join(home, ".cache", "uv", "archive-v0", "tool.py")),
    npmrc: bytes(join(home, ".npmrc"), 10),
    appCache: bytes(join(dataDir, "cache", "models", "index.json")),
    reserve: bytes(join(dataDir, "cache", "disk-room.reserve")),
    oldTemp: oldFolder(join(dataDir, "tmp", "tako-old-download"), ["part.bin"], 8 * HOUR)[0]!,
    oldFolderFreshFile: oldFolder(join(dataDir, "tmp", "tako-long-turn"), ["a.bin"], 8 * HOUR)[0]!,
    freshInside: "",
    movePart: oldFolder(join(dataDir, "tmp", "move-files"), ["upload.part"], 20 * HOUR)[0]!,
    agy: oldFolder(join(dataDir, "tmp", "agy"), ["runtime", "bin"].map((n) => n), 20 * HOUR)[0]!,
    idleCache: bytes(join(browsers, "idle", "Default", "Cache", "Cache_Data", "data_0")),
    idleProfile2: bytes(join(browsers, "idle", "Profile 2", "Code Cache", "js", "x")),
    idleShader: bytes(join(browsers, "idle", "GrShaderCache", "data_0")),
    idleCookies: bytes(join(browsers, "idle", "Default", "Cookies")),
    idleStorage: bytes(join(browsers, "idle", "Default", "Local Storage", "leveldb", "000003.log")),
    busyCache: bytes(join(browsers, "busy", "Default", "Cache", "Cache_Data", "data_0")),
    busyOnWindowsCache: bytes(join(browsers, "busy-on-windows", "Default", "Cache", "Cache_Data", "data_0")),
    chat: bytes(join(dataDir, "messages.db")),
    memory: bytes(join(dataDir, "memory", "facts.json")),
    projects: bytes(join(home, "projects", "site", "index.html"), 256 * 1024),
    snapshot: bytes(join(home, "home", ".tako-snapshot.tar")),
  };
  files.freshInside = bytes(join(dataDir, "tmp", "tako-long-turn", "fresh.bin"));
  symlinkSync("/nonexistent", join(browsers, "busy", "SingletonLock"));
  writeFileSync(join(browsers, "busy-on-windows", "lockfile"), "");
  return { dataDir, files };
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe("cleanRegenerable", () => {
  it("deletes only the app's own caches and old temporary files, and never a running browser's cache, the reserve or anything in the home around it", async () => {
    const { dataDir, files } = machine();
    const result = await cleanRegenerable(dataDir);
    const gone = (path: string) => !existsSync(path);
    expect([files.appCache, files.oldTemp, files.idleCache, files.idleProfile2, files.idleShader].filter(existsSync)).toEqual([]);
    expect([files.npm, files.pip, files.npx, files.uv, files.npmrc, files.reserve, files.oldFolderFreshFile, files.freshInside, files.movePart, files.agy, files.idleCookies, files.idleStorage,
      files.busyCache, files.busyOnWindowsCache, files.chat, files.memory, files.projects, files.snapshot].filter(gone)).toEqual([]);
    expect(result.kinds.map((k) => k.kind).sort()).toEqual(["browserCache", "cache", "temp"]);
  });
});

describe("storageReport", () => {
  it("names what is using the disk, biggest first, and how much a clean would free", async () => {
    const { dataDir } = machine();
    const report = await storageReport(dataDir);
    expect(report.items.filter((item) => !item.cleanable).map((item) => item.kind)).toEqual(["app"]);
    expect(report.items.filter((item) => item.cleanable).map((item) => item.kind).sort()).toEqual(["browserCache", "cache", "temp"]);
    expect(report.cleanableBytes).toBe(report.items.filter((item) => item.cleanable).reduce((sum, item) => sum + item.bytes, 0));
    expect([...report.items].sort((a, b) => b.bytes - a.bytes)).toEqual(report.items);
    expect(report.system).toBeNull();
  });
});

describe("almost full", () => {
  it("is 90% used or under 1 GiB free", () => {
    const GIB = 1024 ** 3, block = 4096, blocks = (20 * GIB) / block;
    const at = (usedShare: number) => diskNumbers({ blocks, bsize: block, bfree: Math.round(blocks * (1 - usedShare)), bavail: Math.round(blocks * (1 - usedShare)) });
    expect(isAlmostFull(at(0.81))).toBe(false);
    expect(isAlmostFull(at(0.9))).toBe(true);
    expect(at(1).usedPercent).toBe(100);
    expect(isAlmostFull(diskNumbers({ blocks: 1000, bsize: block, bfree: 900, bavail: 900 }))).toBe(true);
  });
});
