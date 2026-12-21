import { describe, expect, it } from "vite-plus/test";
import { compactsWhenIdle, openWorkerThread, ownCompactIdleAfterToggle, resendNoticeShows } from "./thread-compaction";
import type { Task } from "@/state/store";

const task = (patch: Partial<Task> = {}): Task => ({ threadId: "worker", title: "Fix the build", createdAt: 1, ...patch });

describe("which conversation is a coding worker", () => {
  const PARENT = { botId: "bot", threadId: "main" };
  const tasks = [task({ threadId: "main" }), task({ threadId: "worker", parent: PARENT }), task({ threadId: "view", parent: PARENT, subagent: { status: "running" } })];

  it("is the open thread another conversation started", () => {
    expect(openWorkerThread({ threadId: "worker", mainThreadId: "main", tasks })?.threadId).toBe("worker");
  });

  it("is never the bot's main chat nor an engine subagent's view", () => {
    expect(openWorkerThread({ threadId: "main", mainThreadId: "main", tasks })).toBeUndefined();
    expect(openWorkerThread({ threadId: "view", mainThreadId: "main", tasks })).toBeUndefined();
  });
});

describe("Compact when idle", () => {
  it("follows the app's setting until the thread has its own choice", () => {
    expect(compactsWhenIdle(task(), null)).toBe(true);
    expect(compactsWhenIdle(task(), { features: { compactIdleChats: false } })).toBe(false);
    expect(compactsWhenIdle(task({ compactIdle: true }), { features: { compactIdleChats: false } })).toBe(true);
  });

  it("keeps the thread's own choice only while it differs from the app's setting", () => {
    expect(ownCompactIdleAfterToggle(task(), null)).toBe(false);
    expect(ownCompactIdleAfterToggle(task({ compactIdle: false }), null)).toBeNull();
    expect(ownCompactIdleAfterToggle(task(), { features: { compactIdleChats: false } })).toBe(true);
    expect(ownCompactIdleAfterToggle(task({ compactIdle: true }), { features: { compactIdleChats: false } })).toBeNull();
  });
});

describe("the notice that the next message resends the whole context", () => {
  const usage = (tokens: number): Task["usage"] => ({ input: 0, output: 0, costUsd: null, turns: 1, context: { tokens, window: 1_000_000 } });
  const cold = task({ cacheExpiresAt: 1_000, usage: usage(240_000) });
  const shows = (patch: Partial<Parameters<typeof resendNoticeShows>[0]> = {}) => resendNoticeShows({ task: cold, busy: false, draft: "", now: 2_000, dismissedFor: undefined, ...patch });

  it("shows once a large thread's prompt cache has expired", () => {
    expect(shows()).toBe(true);
    expect(shows({ now: 999 })).toBe(false);
    expect(shows({ task: task({ usage: usage(240_000) }) })).toBe(false);
  });

  it("stays away from a small thread, a running reply and a command being typed", () => {
    expect(shows({ task: task({ cacheExpiresAt: 1_000, usage: usage(199_999) }) })).toBe(false);
    expect(shows({ busy: true })).toBe(false);
    expect(shows({ draft: "/compact keep the plan" })).toBe(false);
    expect(shows({ draft: "carry on" })).toBe(true);
  });

  it("stays dismissed for the expiry it was dismissed at and returns on a new one", () => {
    expect(shows({ dismissedFor: 1_000 })).toBe(false);
    expect(shows({ task: { ...cold, cacheExpiresAt: 1_500 }, dismissedFor: 1_000 })).toBe(true);
  });
});
