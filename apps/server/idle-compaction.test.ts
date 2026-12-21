import { describe, expect, it } from "vite-plus/test";
import { COMPACT_LEAD_MS, createIdleCompaction, type IdleFacts } from "./idle-compaction.ts";

const HOUR = 60 * 60_000;

const idleThread = (over: Partial<IdleFacts> = {}): IdleFacts => ({
  settingOn: true, threadChoice: undefined, workerThread: true, claude: true, archived: false,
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
    idle.turnStarted("t1");
    idle.usage("t1", { requestStartedAt: startedAt, contextTokens: 250_000, ...usage });
    return idle.turnEnded("t1", compaction).cacheExpiresAt;
  };
  return { idle, turn, advanceTo, compacted, setFacts: (over: Partial<IdleFacts>) => { current = idleThread(over); } };
}

describe("idle compaction", () => {
  it("compacts a big idle thread once, two minutes before its hour-long cache expires", () => {
    const h = harness();
    expect(h.turn(1_000)).toBe(1_000 + HOUR);
    h.advanceTo(1_000 + HOUR - COMPACT_LEAD_MS - 1);
    expect(h.compacted).toEqual([]);
    h.advanceTo(1_000 + HOUR - COMPACT_LEAD_MS);
    expect(h.compacted).toEqual(["t1"]);
    h.turn(1_000 + HOUR - COMPACT_LEAD_MS, { cacheTtlSeconds: 3600, contextTokens: undefined }, true);
    h.advanceTo(10 * HOUR);
    expect(h.compacted).toEqual(["t1"]);
  });

  it("restarts the wait when the person sends another message", () => {
    const h = harness();
    h.turn(0);
    h.turn(30 * 60_000);
    h.advanceTo(HOUR - COMPACT_LEAD_MS);
    expect(h.compacted).toEqual([]);
    h.advanceTo(30 * 60_000 + HOUR - COMPACT_LEAD_MS);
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

  it("never compacts a main chat", () => {
    const h = harness({ workerThread: false });
    h.turn(0);
    h.advanceTo(2 * HOUR);
    expect(h.compacted).toEqual([]);
  });
});
