import type { EffectCallback } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { initialState, type AppState, type Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ effects: [] as EffectCallback[], refs: [] as Array<{ current: unknown }>, refAt: 0, api: vi.fn(), choice: null as string | null }));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useEffect: (effect: EffectCallback) => { fixture.effects.push(effect); },
  useRef: (initial: unknown) => { const at = fixture.refAt++; fixture.refs[at] ??= { current: initial }; return fixture.refs[at]; },
}));
vi.mock("@/lib/language-preference", async (original) => ({ ...await original<typeof import("@/lib/language-preference")>(), useLanguageChoice: () => fixture.choice }));
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), api: fixture.api }));

import { usePresence } from "./use-presence";

const chief: Bot = {
  id: "chief", threadId: "chief-main", name: "Chief", title: "", description: "", notifications: true,
  color: "green", unread: false, messages: [], modelSelection: { instanceId: "fake", model: "test" }, chiefOfStaff: true,
  tasks: [{ threadId: "chief-main", title: "Main", createdAt: 1 }, { threadId: "chief-2", title: "Plans", createdAt: 2 }],
};
const loading: AppState = { ...initialState, bots: [], selectedId: "" };
const loaded: AppState = { ...initialState, bots: [chief], selectedId: "chief", hydrated: true };

/** One render with changed dependencies: run its effects in order, as React would after commit. */
function render(state: AppState) {
  fixture.effects = [];
  fixture.refAt = 0;
  usePresence(state);
  return fixture.effects.map((effect) => effect());
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

type Listener = { scope: "window" | "document"; name: string; fn: () => void; options?: unknown };
function stubDom(options: { visibilityState?: "visible" | "hidden"; takoDesktop?: unknown } = {}) {
  const added: Listener[] = [];
  const removed: Listener[] = [];
  const target = (scope: Listener["scope"]) => ({
    addEventListener: (name: string, fn: () => void, listenerOptions?: unknown) => { added.push({ scope, name, fn, options: listenerOptions }); },
    removeEventListener: (name: string, fn: () => void) => { removed.push({ scope, name, fn }); },
  });
  const doc = { ...target("document"), visibilityState: options.visibilityState ?? "visible" };
  vi.stubGlobal("window", { takoDesktop: options.takoDesktop, ...target("window") });
  vi.stubGlobal("document", doc);
  const fire = (name: string) => { for (const listener of added.filter((entry) => entry.name === name)) listener.fn(); };
  return { added, removed, doc, fire };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fixture.effects = [];
  fixture.refs = [];
  fixture.refAt = 0;
  fixture.api.mockReset();
  fixture.choice = null;
});

describe("usePresence", () => {
  it("sends a newly picked language at once, without waiting for activity or the once-a-minute cooldown", async () => {
    stubDom();
    fixture.api.mockResolvedValue({ ok: true });
    fixture.choice = "en";
    render(loaded);
    await flush();
    fixture.choice = "pt-br";
    render(loaded);
    await flush();
    const languages = fixture.api.mock.calls.map(([, init]) => JSON.parse((init as { body: string }).body).language);
    expect(languages).toEqual(["en", "pt-br"]);
    render(loaded);
    await flush();
    expect(fixture.api).toHaveBeenCalledTimes(2);
  });

  it("posts presence once the bots are loaded, with the chat they have open", async () => {
    stubDom();
    fixture.api.mockResolvedValue({ ok: true });
    render(loading);
    expect(fixture.api).not.toHaveBeenCalled();
    render(loaded);
    await flush();
    expect(fixture.api).toHaveBeenCalledWith("/api/presence/active", { method: "POST", body: JSON.stringify({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, language: "en", threadId: "chief-main" }) });
  });

  it("waits for a hidden window to be shown before the first ping", async () => {
    const dom = stubDom({ visibilityState: "hidden" });
    fixture.api.mockResolvedValue({ ok: true });
    render(loaded);
    await flush();
    expect(fixture.api).not.toHaveBeenCalled();
    dom.fire("visibilitychange");
    await flush();
    expect(fixture.api).not.toHaveBeenCalled();
    dom.doc.visibilityState = "visible";
    dom.fire("visibilitychange");
    await flush();
    expect(fixture.api).toHaveBeenCalledTimes(1);
  });

  it("pings again on focus, at most once a minute, and ignores a failed call", async () => {
    const dom = stubDom();
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    fixture.api.mockRejectedValue(new Error("404"));
    render(loaded);
    await flush();
    expect(fixture.api).toHaveBeenCalledTimes(1);
    dom.fire("focus");
    await flush();
    expect(fixture.api).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_000_000 + 61_000);
    dom.fire("visibilitychange");
    await flush();
    expect(fixture.api).toHaveBeenCalledTimes(2);
  });

  it("counts typing and clicks in the window as the person being here, at most once a minute", async () => {
    const dom = stubDom();
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    fixture.api.mockResolvedValue({ ok: true });
    render(loaded);
    await flush();
    expect(fixture.api).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_000_000 + 60_000);
    dom.fire("keydown");
    await flush();
    expect(fixture.api).toHaveBeenCalledTimes(2);
    now.mockReturnValue(1_000_000 + 90_000);
    dom.fire("keydown");
    dom.fire("pointerdown");
    await flush();
    expect(fixture.api).toHaveBeenCalledTimes(2);
    now.mockReturnValue(1_000_000 + 120_000);
    dom.fire("pointerdown");
    await flush();
    expect(fixture.api).toHaveBeenCalledTimes(3);
    for (const name of ["pointerdown", "keydown"]) {
      expect(dom.added.find((listener) => listener.scope === "window" && listener.name === name)?.options).toEqual({ passive: true });
    }
  });

  it("removes every listener it added when it unmounts", () => {
    const dom = stubDom();
    fixture.api.mockResolvedValue({ ok: true });
    const cleanups = render(loaded);
    expect(dom.added.map(({ scope, name }) => `${scope}:${name}`).sort()).toEqual(["document:visibilitychange", "window:focus", "window:keydown", "window:pointerdown"]);
    for (const cleanup of cleanups) if (typeof cleanup === "function") cleanup();
    const pairs = (listeners: Listener[]) => listeners.map(({ scope, name, fn }) => [`${scope}:${name}`, fn] as const).sort(([a], [b]) => a.localeCompare(b));
    expect(pairs(dom.removed)).toEqual(pairs(dom.added));
  });
});
