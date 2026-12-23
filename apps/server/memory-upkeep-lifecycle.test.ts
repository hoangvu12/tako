import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import { DREAM_MARKER, type DreamConversation } from "./memory-dream.ts";
import { botScope } from "./memory-library.ts";
import { createMemoryUpkeep, type MemoryUpkeep } from "./memory-upkeep.ts";

const BOT = { id: "upkeep-lifecycle", name: "Scout" };
const conversations = (): DreamConversation[] => ["a", "b"].map((threadId) => ({ threadId, lines: [{ by: "person", text: "Keep project updates brief." }] }));

describe("scheduled memory upkeep", () => {
  let loop: MemoryUpkeep;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 25, 10));
    rmSync(DATA_DIR, { recursive: true, force: true });
    mkdirSync(DATA_DIR, { recursive: true });
    loop = createMemoryUpkeep({
      bots: () => [BOT], bot: () => BOT, engine: () => null, busy: () => false,
      updates: { scope: botScope, conversations: () => [], localMidnightMs: () => 0 },
      tidyHour: () => 3,
    });
  });

  afterEach(async () => {
    loop.stop();
    await loop.idle();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("waits a full startup delay again after restarting", async () => {
    loop.start();
    await vi.advanceTimersByTimeAsync(30_000);
    loop.stop();
    loop.start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(loop.status(BOT.id).lastUpdates).toBeUndefined();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(loop.status(BOT.id).lastUpdates).toBeDefined();
  });

  it.each(["startup", "interval"] as const)("ignores an already queued %s callback from a stopped generation", async (kind) => {
    const timeout = vi.spyOn(globalThis, "setTimeout");
    const interval = vi.spyOn(globalThis, "setInterval");
    loop.start();
    const callback = (kind === "startup" ? timeout.mock.calls[0]![0] : interval.mock.calls[0]![0]) as () => void;
    loop.stop();
    loop.start();
    callback();
    await loop.idle();
    expect(loop.status(BOT.id).lastUpdates).toBeUndefined();
  });

  it("starts a fresh dream after restart while the old response is pending and keeps it single-flight", async () => {
    let releaseOld!: (answer: string) => void;
    let releaseNew!: (answer: string) => void;
    const oldResponse = new Promise<string>((resolve) => { releaseOld = resolve; });
    const newResponse = new Promise<string>((resolve) => { releaseNew = resolve; });
    const generateText = vi.fn().mockReturnValueOnce(oldResponse).mockReturnValue(newResponse);
    loop = createMemoryUpkeep({
      bots: () => [BOT], bot: () => BOT, engine: () => ({ generateText }), busy: () => false,
      tidyHour: () => 3,
      dreamer: () => BOT.id,
      conversations,
    });
    try {
      loop.start();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(generateText).toHaveBeenCalledTimes(1);
      expect(generateText.mock.calls[0]![0]).toContain(DREAM_MARKER);
      loop.stop();
      loop.start();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(generateText).toHaveBeenCalledTimes(2);
      expect(generateText.mock.calls[1]![0]).toContain(DREAM_MARKER);
      const current = loop.dream(BOT.id);
      releaseOld('{"ideas":[{"text":"Send detailed project updates on a schedule","from":[1,2]}]}');
      await vi.advanceTimersByTimeAsync(0);
      expect(loop.status(BOT.id).lastDream).toBeUndefined();
      expect(loop.dream(BOT.id)).toBe(current);
      expect(generateText).toHaveBeenCalledTimes(2);
      releaseNew('{"ideas":[{"text":"Send brief project updates on a schedule","from":[1,2]}]}');
      await current;
      await loop.idle();
      expect(loop.status(BOT.id).lastDream).toMatchObject({
        at: new Date(2026, 8, 25, 10, 2).getTime(),
        ideas: ["Send brief project updates on a schedule"],
      });
    } finally {
      releaseOld("{}");
      releaseNew("{}");
    }
  });

  it("discards a dream answered after a restart during its model call", async () => {
    let release!: (answer: string) => void;
    const held = new Promise<string>((resolve) => { release = resolve; });
    const generateText = vi.fn(() => held);
    loop = createMemoryUpkeep({
      bots: () => [BOT], bot: () => BOT, engine: () => ({ generateText }), busy: () => false,
      tidyHour: () => 3,
      dreamer: () => BOT.id,
      conversations,
    });
    loop.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(generateText).toHaveBeenCalledTimes(1);
    const stateFile = join(DATA_DIR, "memory-upkeep.json");
    const saved = () => existsSync(stateFile) ? readFileSync(stateFile, "utf8") : null;
    const before = saved();
    loop.stop();
    loop.start();
    release('{"ideas":[{"text":"Send brief project updates on a schedule","from":[1,2]}]}');
    await vi.advanceTimersByTimeAsync(0);
    await loop.idle();
    expect(saved()).toBe(before);
    expect(loop.status(BOT.id).lastDream).toBeUndefined();
    await vi.advanceTimersByTimeAsync(60_000);
    await loop.idle();
    expect(loop.status(BOT.id).lastDream?.ideas).toEqual(["Send brief project updates on a schedule"]);
  });
});
