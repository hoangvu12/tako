// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { ApiError } from "@/state/api";
import { keepsNone } from "./synced-prefs";

const ORDER = "tako.sidebarSectionOrder.v1", SEND_KEY = "tako-send-key";

function serverAnsweringOnRequest() {
  const prefs: Record<string, { value: string | null; at: number }> = {};
  const waiting: Array<{ method: string; name?: string; answer: () => void; drop: () => void }> = [];
  vi.stubGlobal("fetch", (_path: string, init?: RequestInit) => new Promise((resolve, reject) => {
    const method = init?.method ?? "GET";
    const sent = init?.body ? JSON.parse(String(init.body)) as { name: string; value: string | null; at: number } : undefined;
    waiting.push({
      method, name: sent?.name,
      answer: () => {
        if (!sent) return resolve(Response.json({ prefs }));
        const ok = sent.at >= (prefs[sent.name]?.at ?? 0);
        if (ok) prefs[sent.name] = { value: sent.value, at: sent.at };
        resolve(Response.json({ ok, at: prefs[sent.name]!.at }));
      },
      drop: () => reject(new TypeError("offline")),
    });
  }));
  const next = async (method: string) => {
    await vi.waitFor(() => expect(waiting[0]?.method).toBe(method));
    return waiting.shift()!;
  };
  return { prefs, waiting, next };
}
const settle = () => vi.advanceTimersByTimeAsync(0);

describe("a change on this page and on another screen at the same time", () => {
  let prefs: typeof import("./synced-prefs");
  beforeEach(async () => {
    vi.useFakeTimers();
    localStorage.clear();
    vi.resetModules();
    prefs = await import("./synced-prefs");
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const choose = (value: string) => { localStorage.setItem(ORDER, value); prefs.pushSyncedPrefsSoon([ORDER]); };
  const elsewhere = (there: ReturnType<typeof serverAnsweringOnRequest>, name: string, value: string) => { there.prefs[name] = { value, at: Date.now() }; };

  it("keeps a choice made while the one before it is still being saved", async () => {
    const there = serverAnsweringOnRequest();
    choose("first");
    await vi.advanceTimersByTimeAsync(250);
    const saving = await there.next("PUT");
    choose("second");
    saving.answer();
    await settle();
    elsewhere(there, ORDER, "from another screen");
    const read = prefs.pullSyncedPrefs();
    (await there.next("GET")).answer();
    await read;
    expect(localStorage.getItem(ORDER)).toBe("second");
    await vi.advanceTimersByTimeAsync(250);
    (await there.next("PUT")).answer();
    await settle();
    expect(there.prefs[ORDER]?.value).toBe("second");
  });

  it("keeps a new order whose save failed, and sends it with the next one", async () => {
    const there = serverAnsweringOnRequest();
    elsewhere(there, ORDER, "old order");
    choose("new order");
    await vi.advanceTimersByTimeAsync(250);
    (await there.next("PUT")).drop();
    await settle();
    const read = prefs.pullSyncedPrefs();
    (await there.next("GET")).answer();
    await read;
    expect(localStorage.getItem(ORDER)).toBe("new order");
    prefs.pushSyncedPrefsSoon([]);
    await vi.advanceTimersByTimeAsync(250);
    (await there.next("PUT")).answer();
    await settle();
    expect(there.prefs[ORDER]?.value).toBe("new order");
  });

  it("takes a setting changed on another screen while this page was saving", async () => {
    const there = serverAnsweringOnRequest();
    choose("mine");
    await vi.advanceTimersByTimeAsync(250);
    const saving = await there.next("PUT");
    elsewhere(there, SEND_KEY, "mod-enter");
    void prefs.pullSyncedPrefs();
    saving.answer();
    (await there.next("GET")).answer();
    await settle();
    expect(localStorage.getItem(SEND_KEY)).toBe("mod-enter");
  });

  it("reads everything asked for while busy, and is done only once it is taken", async () => {
    const there = serverAnsweringOnRequest();
    const first = prefs.pullSyncedPrefs([]);
    const all = prefs.pullSyncedPrefs();
    let taken: string | null | undefined;
    void all.then(() => { taken = localStorage.getItem(SEND_KEY); });
    const orderOnly = prefs.pullSyncedPrefs([ORDER]);
    (await there.next("GET")).answer();
    await first;
    elsewhere(there, SEND_KEY, "mod-enter");
    elsewhere(there, ORDER, "theirs");
    (await there.next("GET")).answer();
    await Promise.all([all, orderOnly]);
    expect(taken).toBe("mod-enter");
    expect(localStorage.getItem(ORDER)).toBe("theirs");
  });
});

describe("synced preferences", () => {
  it("stop asking a place that keeps no one's preferences, or a computer whose bots moved, and keep asking after a passing refusal", () => {
    expect(keepsNone(new ApiError("no", 403))).toBe(true);
    expect(keepsNone(new ApiError("no", 404))).toBe(true);
    expect(keepsNone(new ApiError("moved", 409, { error: "Your bots live on My Cloud now.", code: "moved" }))).toBe(true);
    expect(keepsNone(new ApiError("busy", 409, { error: "busy" }))).toBe(false);
    expect(keepsNone(new ApiError("down", 503))).toBe(false);
    expect(keepsNone(new TypeError("fetch failed"))).toBe(false);
  });
});
