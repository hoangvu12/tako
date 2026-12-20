import { existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { SCRATCH_IDLE_MS, touchScratchFolder, scratchRoot, sweepScratchFolders } from "./scratch-folders.ts";
import { removeTempDir } from "./testing/cleanup.ts";

let temp: string;
let root: string;

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), "dusk-scratch-folders-"));
  root = scratchRoot(join(temp, "data"), temp);
});

afterEach(async () => {
  await removeTempDir(temp);
});

const DAY = 24 * 60 * 60_000;

function aged(dir: string, ms: number): void {
  const when = new Date(Date.now() - ms);
  utimesSync(dir, when, when);
}

describe("a conversation's scratch folder", () => {
  it("lives in the system temp folder, apart from each server's data folder", () => {
    expect(dirname(root)).toBe(join(temp, "takodachi-scratch"));
    expect(scratchRoot(join(temp, "demo-data"), temp), "another server's").not.toBe(root);
    const folder = touchScratchFolder("bot-a", "thread-1", root);
    expect(folder).toBe(join(root, "bot-a", "thread-1"));
    expect(existsSync(folder!)).toBe(true);
  });

  it("is made fresh again at each turn, so the sweep counts from the last one", () => {
    const folder = touchScratchFolder("bot-a", "thread-1", root)!;
    aged(folder, 30 * DAY);
    touchScratchFolder("bot-a", "thread-1", root);
    expect(sweepScratchFolders({ root, conversationExists: () => true })).toEqual([]);
  });

  it("is never made from ids that could leave the root", () => {
    expect(touchScratchFolder("..", "thread-1", root)).toBeNull();
    expect(touchScratchFolder("bot-a", "../../etc", root)).toBeNull();
    expect(existsSync(join(root, ".."))).toBe(false);
  });

  it.skipIf(process.platform === "win32").each([["the root", () => root], ["the folder of every root", () => dirname(root)]])("refuses %s when it is a link, and the sweep never follows it", (_name, linked) => {
    const elsewhere = join(temp, "elsewhere");
    const planted = linked() === root ? elsewhere : join(elsewhere, basename(root));
    mkdirSync(join(planted, "bot-a", "thread-1"), { recursive: true });
    mkdirSync(dirname(linked()), { recursive: true });
    symlinkSync(elsewhere, linked());
    expect(touchScratchFolder("bot-a", "thread-2", root)).toBeNull();
    expect(sweepScratchFolders({ root, conversationExists: () => false })).toEqual([]);
    expect(existsSync(join(planted, "bot-a", "thread-1"))).toBe(true);
  });
});

describe("the scratch sweep", () => {
  it("deletes conversations that are gone or unused for a week, and keeps the rest", () => {
    const fresh = touchScratchFolder("bot-a", "fresh", root)!;
    const idle = touchScratchFolder("bot-a", "idle", root)!;
    const deleted = touchScratchFolder("bot-a", "deleted", root)!;
    const goneBot = touchScratchFolder("bot-gone", "thread-1", root)!;
    writeFileSync(join(idle, "clone.bin"), "x");
    aged(fresh, SCRATCH_IDLE_MS - DAY);
    aged(idle, SCRATCH_IDLE_MS + DAY);

    const removed = sweepScratchFolders({ root, conversationExists: (botId, threadId) => botId === "bot-a" && threadId !== "deleted" });

    expect(removed.sort()).toEqual([deleted, goneBot, idle].sort());
    expect(existsSync(fresh)).toBe(true);
    expect(existsSync(join(root, "bot-gone"))).toBe(false);
  });

  it("leaves anything in the root that it did not make", () => {
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "note.txt"), "keep");
    mkdirSync(join(root, "not an id", "thread-1"), { recursive: true });
    sweepScratchFolders({ root, conversationExists: () => false });
    expect(readdirSync(root).sort()).toEqual(["not an id", "note.txt"]);
  });
});
