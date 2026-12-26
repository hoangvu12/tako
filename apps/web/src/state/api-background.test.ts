import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { cloudAsleep, markCloudAsleep, resetCloudPowerForTests } from "../lib/cloud-power";
import { api, ApiError } from "./store";

afterEach(() => { vi.unstubAllGlobals(); });

describe("api() and a Cloud home that sleeps", () => {
  it("marks background polls, and leaves every other request as before", async () => {
    const fetch = vi.fn(async (_path: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await api("/api/threads");
    await api("/api/upload", { method: "PUT", headers: { "x-tako-sha256": "abc" } });
    const sent = fetch.mock.calls.map(([, init]) => new Headers(init?.headers));
    expect(sent[0].get("content-type")).toBe("application/json");
    expect(sent[0].get("x-tako-background")).toBe("1");
    expect(sent[1].get("content-type")).toBeNull();
    expect(sent[1].get("x-tako-sha256")).toBe("abc");
  });

  it("holds background requests while the page is hidden, one per path, and sends them once it shows", async () => {
    const fetch = vi.fn(async (_path: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const page = hiddenPage();
    vi.stubGlobal("document", page);
    const held = [api("/api/limit-resets", { background: true }), api("/api/limit-resets", { background: true }), api("/api/inbox", { background: true }),
      api("/api/inbox/a/read", { method: "POST", background: true })];
    await api("/api/threads");
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(["/api/threads"]);
    page.show();
    await Promise.all(held);
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(["/api/threads", "/api/limit-resets", "/api/inbox", "/api/inbox/a/read"]);
    expect(page.listeners.size).toBe(0);
  });

  it("wakes a home that fell asleep while the page was hidden as soon as it shows, then sends the held read, and lets a caller's signal end the wait", async () => {
    const fetch = vi.fn(async (_path: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const page = hiddenPage();
    vi.stubGlobal("document", page);
    const controller = new AbortController();
    const mine = api("/api/team-map", { background: true, signal: controller.signal });
    controller.abort();
    await expect(mine).rejects.toMatchObject({ name: "AbortError" });
    page.show();
    // the page showing again is the person back: it wakes the home first, then the held read goes out
    await expect(held).resolves.toEqual({});
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(["/api/cloud/wake", "/api/limit-resets"]);
  });
});

function hiddenPage() {
  const listeners = new Set<() => void>();
  const page = {
    visibilityState: "hidden" as DocumentVisibilityState,
    listeners,
    addEventListener: (_type: string, listener: () => void) => { listeners.add(listener); },
    expect(new Headers(fetch.mock.calls[1]![1]?.headers).get("x-tako-background")).toBe("1");
    removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener); },
    show() { page.visibilityState = "visible"; for (const listener of Array.from(listeners)) listener(); },
  };
  return page;
}
    const held = api("/api/limit-resets", { background: true });
