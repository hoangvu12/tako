import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { SecretHolds } from "./browser-secret-hold.ts";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const at = (url: string) => async () => url;
const inTab = (tab?: string) => async () => tab;

describe("a secret held on a page", () => {
  it("refuses page scripts on that page until the hold ends, and lets them run once the page moved", async () => {
    const holds = new SecretHolds(async () => true, { hide: () => {} });
    holds.hold("s", { url: "https://example.com/login#step", ms: 60_000 });
    expect(await holds.refuses("s", at("https://example.com/login"), inTab())).toBe(true);
    expect(await holds.refuses("other", at("https://example.com/login"), inTab())).toBe(false);
    vi.advanceTimersByTime(59_000);
    expect(await holds.refuses("s", at("https://example.com/login#other"), inTab())).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(await holds.refuses("s", at("https://example.com/login"), inTab())).toBe(false);
    holds.hold("s", { url: "https://example.com/login", ms: 60_000 });
    expect(await holds.refuses("s", at("https://example.com/dashboard"), inTab())).toBe(false);
    expect(await holds.refuses("s", at("https://example.com/login"), inTab())).toBe(false);
  });

  it("belongs to the tab it was typed in: a page in another tab neither meets the hold nor ends it", async () => {
    const holds = new SecretHolds(async () => true, { hide: () => {} });
    holds.hold("s", { url: "https://example.com/login", ms: 60_000, tab: "T1" });
    expect(await holds.refuses("s", at("https://example.com/other"), inTab("T2"))).toBe(false);
    expect(await holds.refuses("s", at("https://example.com/login"), inTab("T2"))).toBe(false);
    expect(await holds.refuses("s", at("https://example.com/login"), inTab("T1"))).toBe(true);
    expect(await holds.refuses("s", at("https://example.com/next"), inTab("T1"))).toBe(false);
    expect(await holds.refuses("s", at("https://example.com/login"), inTab("T1"))).toBe(false);
  });

  it("keeps a page the person typed on shut after a login was filled in a second tab and a script ran in a third", async () => {
    const holds = new SecretHolds(async () => true, { hide: () => {} });
    holds.personTyped("s", "https://example.com/form", "typed", "T1");
    holds.hold("s", { url: "https://example.com/login", ms: 60_000, tab: "T2" });
    expect(await holds.refuses("s", at("https://example.com/news"), inTab("T3"))).toBe(false);
    expect(await holds.refuses("s", at("https://example.com/form"), inTab("T1"))).toBe(true);
  });

  it("counts a page whose address cannot be read as the held one", async () => {
    const holds = new SecretHolds(async () => true, { hide: () => {} });
    holds.hold("s", { url: "https://example.com/login", ms: 60_000 });
    expect(await holds.refuses("s", at(""), inTab())).toBe(true);
  });

  it("clears a form left for the bot when the hold ends, and keeps refusing until the clear has run", async () => {
    let ran = false;
    const runClear = vi.fn(async (_session: string, clear: () => Promise<void>) => { if (!ran) return false; await clear(); return true; });
    const clear = vi.fn(async () => undefined);
    const holds = new SecretHolds(runClear, { hide: () => {} });
    holds.hold("s", { url: "https://example.com/login", ms: 60_000, clear });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runClear).toHaveBeenCalledTimes(1);
    expect(clear).not.toHaveBeenCalled();
    expect(await holds.refuses("s", at("https://example.com/login"), inTab())).toBe(true);
    expect(await holds.refuses("s", at("https://example.com/next"), inTab())).toBe(false);
    expect(await holds.refuses("s", at("https://example.com/login"), inTab())).toBe(true);
    ran = true;
    holds.hold("s", { url: "https://example.com/login", ms: 60_000, clear });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(await holds.refuses("s", at("https://example.com/login"), inTab())).toBe(false);
  });

  it("hides the page's picture from the first key until what was typed is sent, however long that takes, and again from the next fill", async () => {
    let stands = true;
    const shown: boolean[] = [];
    const holds = new SecretHolds(async () => true, { hide: (_session, hidden) => { shown.push(!hidden); } });
    const filled = { held: { url: "https://example.com/login", ms: 60_000, clear: async () => undefined, unsentStands: async () => stands } };
    await holds.whileTyping("s", async () => {
      expect([shown, await holds.hidesPage("s")]).toEqual([[false], true]);
      return filled;
    });
    await vi.advanceTimersByTimeAsync(20_000);
    expect([shown.includes(true), await holds.hidesPage("s")]).toEqual([false, true]);
    stands = false;
    expect(await holds.hidesPage("s")).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(shown.at(-1)).toBe(true);
    stands = true;
    await holds.whileTyping("s", async () => filled);
    expect(shown.at(-1)).toBe(false);
    await vi.advanceTimersByTimeAsync(61_000);
    expect([shown.at(-1), await holds.hidesPage("s")]).toEqual([true, false]);
  });

  it("keeps and clears the password of one tab when a second tab is filled", async () => {
    const holds = new SecretHolds(async (_session, clear) => { await clear(); return true; }, { hide: () => {} });
    const cleared: string[] = [];
    const fill = (url: string) => holds.hold("s", { url, ms: 60_000, clear: async () => { cleared.push(url); }, unsentStands: async () => !cleared.includes(url) });
    fill("https://example.com/login");
    await vi.advanceTimersByTimeAsync(10_000);
    fill("https://example.org/login");
    expect(await holds.refuses("s", at("https://example.com/login"), inTab())).toBe(true);
    await vi.advanceTimersByTimeAsync(50_000);
    expect(cleared).toEqual(["https://example.com/login"]);
    expect(await holds.refuses("s", at("https://example.com/login"), inTab())).toBe(false);
    expect([await holds.refuses("s", at("https://example.org/login"), inTab()), await holds.hidesPage("s")]).toEqual([true, true]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect([cleared.length, holds.sessions()]).toEqual([2, []]);
  });

  it("forgets a session's hold and its clear when the browser closes", async () => {
    const runClear = vi.fn(async () => true);
    const holds = new SecretHolds(runClear, { hide: () => {} });
    holds.hold("s", { url: "https://example.com/login", ms: 60_000, clear: async () => undefined });
    expect(holds.sessions()).toEqual(["s"]);
    holds.drop("s");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runClear).not.toHaveBeenCalled();
    expect(holds.sessions()).toEqual([]);
    expect(await holds.refuses("s", at("https://example.com/login"), inTab())).toBe(false);
  });
});
