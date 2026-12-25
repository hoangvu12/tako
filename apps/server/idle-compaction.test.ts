import { describe, expect, it } from "vite-plus/test";
import { createCacheKeepWarm, type KeepWarmTarget } from "./cache-keepwarm.ts";
import { createIdleCompaction, type IdleFacts } from "./idle-compaction.ts";

const HOUR = 60 * 60_000;
const MINUTE = 60_000;

const idleThread = (over: Partial<IdleFacts> = {}): IdleFacts => ({
  settingOn: true, threadChoice: undefined, compactable: true, claude: true, archived: false,
  contextTokens: 250_000, busy: false, awaitingAnswer: false, backgroundRunning: false, queued: false, ...over,
});

function harness(facts: Partial<IdleFacts> = {}) {
  let now = 0;
  const timers: { at: number; fire: () => void; cancelled: boolean }[] = [];
  const compacted: string[] = [];
  let current = idleThread(facts);
  const idle = createIdleCompaction({
    now: () => now,
    after: (ms, fire) => {
      const timer = { at: now + ms, fire, cancelled: false };
      timers.push(timer);
      return { cancel: () => { timer.cancelled = true; } };
    },
    facts: () => current,
    compact: (threadId) => compacted.push(threadId),
  });
  const advanceTo = (at: number) => {
    for (const timer of timers.filter((t) => !t.cancelled && t.at <= at).sort((a, b) => a.at - b.at)) {
      now = timer.at;
      timer.cancelled = true;
      timer.fire();
    }
    now = at;
  };
  const turn = (startedAt: number, usage: { cacheTtlSeconds?: number; contextTokens?: number } = { cacheTtlSeconds: 3600 }, compaction = false) => {
    now = startedAt;
    idle.turnStarted("t1", compaction);
    idle.usage("t1", { requestStartedAt: startedAt, contextTokens: 250_000, ...usage });
    return idle.turnEnded("t1").cacheExpiresAt;
  };
  return { idle, turn, advanceTo, compacted, setFacts: (over: Partial<IdleFacts>) => { current = idleThread(over); } };
}

describe("idle compaction", () => {
  it("compacts a big idle thread once, two minutes before its hour-long cache expires", () => {
    const h = harness();
    expect(h.turn(0)).toBe(HOUR);
    h.advanceTo(58 * MINUTE - 1);
    expect(h.compacted).toEqual([]);
    h.advanceTo(58 * MINUTE);
    expect(h.compacted).toEqual(["t1"]);
    h.turn(58 * MINUTE, { cacheTtlSeconds: 3600, contextTokens: undefined }, true);
    h.advanceTo(10 * HOUR);
    expect(h.compacted).toEqual(["t1"]);
  });

  it("restarts the wait when the person sends another message", () => {
    const h = harness();
    h.turn(0);
    h.turn(30 * MINUTE);
    h.advanceTo(58 * MINUTE);
    expect(h.compacted).toEqual([]);
    h.advanceTo(88 * MINUTE);
    expect(h.compacted).toEqual(["t1"]);
  });

  it("leaves a five-minute cache, a small context and a thread switched off alone", () => {
    const short = harness();
    expect(short.turn(0, { cacheTtlSeconds: 300 })).toBe(5 * 60_000);
    short.advanceTo(2 * HOUR);
    expect(short.compacted).toEqual([]);

    const small = harness();
    small.turn(0, { cacheTtlSeconds: 3600, contextTokens: 120_000 });
    small.advanceTo(2 * HOUR);
    expect(small.compacted).toEqual([]);

    const off = harness({ settingOn: true, threadChoice: false });
    off.turn(0);
    off.advanceTo(2 * HOUR);
    expect(off.compacted).toEqual([]);

    const onForThread = harness({ settingOn: false, threadChoice: true });
    onForThread.turn(0);
    onForThread.advanceTo(2 * HOUR);
    expect(onForThread.compacted).toEqual(["t1"]);
  });

  it("does not compact a thread that got busy or a question while it waited", () => {
    const h = harness();
    h.turn(0);
    h.setFacts({ awaitingAnswer: true });
    h.advanceTo(2 * HOUR);
    expect(h.compacted).toEqual([]);
  });

  it("waits out a question or background work that was there when the turn ended, and compacts once it is gone", () => {
    const h = harness({ awaitingAnswer: true, backgroundRunning: true });
    h.turn(0);
    h.setFacts({});
    h.advanceTo(58 * MINUTE);
    expect(h.compacted).toEqual(["t1"]);
  });

  it("forgets a waiting compaction when the thread's setting is turned off, even if it is turned back on", () => {
    const h = harness();
    h.turn(0);
    h.setFacts({ threadChoice: false });
    h.idle.settingsChanged();
    h.setFacts({ threadChoice: true });
    h.advanceTo(2 * HOUR);
    expect(h.compacted).toEqual([]);
  });

  it("says a chat compacts when idle only while it is big enough, switched on and not a subagent's view", () => {
    const h = harness();
    h.turn(0);
    expect(h.idle.compactsWhenIdle("t1")).toBe(true);
    h.turn(MINUTE, { cacheTtlSeconds: 3600, contextTokens: 120_000 });
    expect(h.idle.compactsWhenIdle("t1")).toBe(false);
    h.turn(2 * MINUTE);
    h.setFacts({ threadChoice: false });
    expect(h.idle.compactsWhenIdle("t1")).toBe(false);
    h.setFacts({ compactable: false });
    expect(h.idle.compactsWhenIdle("t1")).toBe(false);
  });

  it("never compacts a subagent's view", () => {
    const h = harness({ compactable: false });
    h.turn(0);
    h.advanceTo(2 * HOUR);
    expect(h.compacted).toEqual([]);
  });
});

describe("keep-warm beside idle compaction", () => {
  const target: KeepWarmTarget = { threadId: "t1", botId: "b1", instanceId: "claude" };

  function chat() {
    let now = 0;
    let timers: { at: number; fire: () => void; live: boolean }[] = [];
    const after = (ms: number, fire: () => void) => {
      const timer = { at: now + ms, fire, live: true };
      timers.push(timer);
      return { cancel: () => { timer.live = false; } };
    };
    const compacted: string[] = [], pings: string[] = [];
    const idle = createIdleCompaction({ now: () => now, after, facts: () => idleThread(), compact: (threadId) => compacted.push(threadId) });
    const keepWarm = createCacheKeepWarm({
      now: () => now, after,
      windowMs: () => 3 * HOUR,
      ineligible: ({ threadId }) => idle.compactsWhenIdle(threadId) ? "this chat compacts when idle instead" : null,
      busy: () => false,
      ping: async ({ threadId }) => { pings.push(threadId); return { ok: true, input: 4, cacheRead: 240_000, cacheWrite: 30, output: 2, costUsd: 0.05, model: null }; },
      hold: () => {}, book: () => {}, changed: () => {},
    });
    const turn = (usage: { cacheTtlSeconds?: number }, compaction = false) => {
      keepWarm.noteTurnStarted("t1");
      idle.turnStarted("t1", compaction);
      idle.usage("t1", { requestStartedAt: now, contextTokens: 240_000, ...usage });
      keepWarm.noteTurnCompleted(target, { ok: true, contextTokens: 240_000 });
      idle.turnEnded("t1");
    };
    const firstHour = async () => {
      const end = now + HOUR;
      for (let next; (next = timers.filter((t) => t.live && t.at <= end).sort((a, b) => a.at - b.at)[0]);) {
        now = next.at;
        next.live = false;
        next.fire();
        for (let i = 0; i < 10; i++) await Promise.resolve();
      }
      timers = timers.filter((t) => t.live);
      now = end;
      return { idleCompacted: compacted.length > 0, keepWarmPinged: pings.length > 0 };
    };
    return { turn, firstHour };
  }

  const firstHourAfter = async (usage: { cacheTtlSeconds?: number }, compaction = false) => {
    const c = chat();
    c.turn(usage, compaction);
    return c.firstHour();
  };

  it("keeps a 240k chat warm unless idle compaction arms for it, and then only compacts it", async () => {
    expect({
      unknownTtl: await firstHourAfter({}),
      fiveMinutes: await firstHourAfter({ cacheTtlSeconds: 300 }),
      oneHour: await firstHourAfter({ cacheTtlSeconds: 3600 }),
      oneHourAfterItsOwnCompaction: await firstHourAfter({ cacheTtlSeconds: 3600 }, true),
    }).toEqual({
      unknownTtl: { idleCompacted: false, keepWarmPinged: true },
      fiveMinutes: { idleCompacted: false, keepWarmPinged: true },
      oneHour: { idleCompacted: true, keepWarmPinged: false },
      oneHourAfterItsOwnCompaction: { idleCompacted: false, keepWarmPinged: true },
    });
  });

  it("keeps a chat warm when the first request after a restart only read the cache, so no expiry is known yet", async () => {
    expect(await firstHourAfter({ cacheTtlSeconds: undefined })).toEqual({ idleCompacted: false, keepWarmPinged: true });
  });
});
