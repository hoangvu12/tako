// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { publishLiveFrame } from "@/lib/live-events";
import { emptyRightSide } from "@/state/right-side";
import { BotEditorStore, initialState, type AppState, type Bot } from "@/state/store";
import type { ComputerInUse } from "../../../../../../packages/shared/computer-use";
import { ComputerTab } from "@/components/organisms/right-side/ComputerTab";
import { BrowserOffers, ComputerOffers } from "@/components/organisms/right-side/offers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const workshop = { id: "d1", name: "Workshop", self: false, online: true, alwaysOn: true, platform: "win32" };
const nova: Bot = { id: "nova", threadId: "t1", name: "Nova", title: "", description: "", color: "green", busy: true,
  modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, notifications: true, unread: false, messages: [] };
const using = (watch: ComputerInUse["watch"]): ComputerInUse => ({ deviceId: "d1", name: "Workshop", watch });

let root: Root;
let now: ComputerInUse | null;
let watched: string[];
let pressed: string[], stepRuns: boolean, askedWhatItUses: number;
beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  vi.useFakeTimers();
  now = using("tab");
  watched = [];
  pressed = []; stepRuns = false; askedWhatItUses = 0;
  window.takoDesktop = {} as typeof window.takoDesktop;
  vi.stubGlobal("EventSource", class { constructor(address: string) { watched.push(address); } close() {} addEventListener() {} removeEventListener() {} });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path === "/api/bots/nova/browser/action?threadId=t1") {
      const { type } = JSON.parse(String(init!.body)) as { type: string };
      if (type === "take") return Response.json({ ok: true, waited: stepRuns });
      pressed.push(type);
    }
    if (path === "/api/bots/nova/computer-use?threadId=t1") { askedWhatItUses += 1; return Response.json({ using: now }); }
    if (path === "/api/devices") return Response.json({ tailnet: true, devices: [workshop] });
    if (path === "/api/screens/d1/open") return Response.json({ state: "locked" });
    return Response.json({});
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  delete window.takoDesktop;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const page = (children: ReactNode, state: Partial<AppState> = {}) => {
  const value = { state: { ...initialState, hydrated: true, bots: [nova], selectedId: nova.id, rightSide: emptyRightSide, ...state } as AppState,
    dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children });
};
async function show(children: ReactNode, state: Partial<AppState> = {}) {
  await act(async () => root.render(page(children, state)));
  await pass(50);
}
const tab = createElement(ComputerTab, { tab: { kind: "computer", botId: nova.id } });
const showTab = () => show(tab);
const openAtOnce = () => act(() => root.render(page(tab)));
const hears = async (next: ComputerInUse | null) => {
  now = next;
  await act(async () => publishLiveFrame({ kind: "computer-use", botId: nova.id, threadId: nova.threadId, using: next }));
  await pass(100);
};
const browser = () => document.querySelector<HTMLElement>('[aria-label="Nova’s browser"]');
const screen = () => document.querySelector<HTMLElement>('[aria-label="Workshop\'s screen"]');

describe("the Computer tab of a bot that works on one of the person's computers", () => {
  it("shows the bot's own browser tab, then the whole screen once the bot uses more than web pages", async () => {
    await showTab();
    expect(browser()).not.toBeNull();
    expect(screen()).toBeNull();
    expect(document.body.textContent).toContain("Nova is using Workshop");
    await hears(using("screen"));
    expect(browser()).toBeNull();
    expect(screen()).not.toBeNull();
  });

  it("shows a rented computer the same way: the page, then the whole computer", async () => {
    const rented = (watch: ComputerInUse["watch"]): ComputerInUse => ({ deviceId: null, name: "Cloudy", watch });
    now = rented("tab");
    await showTab();
    expect(browser()).not.toBeNull();
    expect(document.body.textContent).toContain("Nova is using Cloudy");
    await hears(rented("screen"));
    expect(browser()).toBeNull();
    expect(document.querySelector("[data-panel-screen]")).not.toBeNull();
    expect(document.body.textContent).toContain("Nova is using Cloudy");
    expect(document.body.textContent).not.toContain("Nova's screen");
  });

  it("opened again, shows the computer at once and asks nothing", async () => {
    await showTab();
    await show(null);
    expect(browser()).toBeNull();
    openAtOnce();
    expect(browser()).not.toBeNull();
    await pass(1_000);
    expect(askedWhatItUses).toBe(1);
  });

  it("opened again after the bot went to another computer, never shows the one it left", async () => {
    await showTab();
    await show(null);
    await hears(using("screen"));
    await hears(null);
    openAtOnce();
    expect(browser()).toBeNull();
    await pass(100);
    expect(browser()).toBeNull();
    expect(screen()).toBeNull();
    expect(askedWhatItUses).toBe(2);
  });

  it("watches the browser of this chat, since each chat can work on another computer", async () => {
    vi.stubGlobal("ResizeObserver", class { constructor(readonly resized: () => void) {} observe() { this.resized(); } disconnect() {} });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 800, height: 500 } as DOMRect);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage() {} } as never);
    await showTab();
    const view = watched.map((address) => new URL(address, "http://localhost")).find(({ pathname }) => pathname === "/api/bots/nova/browser/live");
    expect(view?.searchParams.get("threadId")).toBe("t1");
  });

  describe("whose view", () => {
    const REFUSED = "Too many browser views are open. Close another browser panel first.";
    let server: "is away" | "refuses" | "shows the page", views: Array<{ hears(name: string, data?: object): void }>;
    beforeEach(() => {
      views = [];
      vi.stubGlobal("EventSource", class {
        readonly heard = new Map<string, (event: Event) => void>();
        constructor(address: string) {
          if (!address.includes("/browser/live")) return;
          views.push(this);
          setTimeout(() => {
            if (server === "is away") { this.hears("error"); return; }
            if (server === "refuses") { this.hears("error", { retryable: false, message: REFUSED }); return; }
            this.hears("ready", { viewerId: "v1" });
            this.hears("frame", { seq: 1, data: "/9j/", metadata: {} });
            this.hears("tabs", { tabs: [{ tabId: "t1", title: "Example", url: "https://example.com/", active: true }] });
          }, 10);
        }
        hears(name: string, data?: object) { this.heard.get(name)!(data ? new MessageEvent(name, { data: JSON.stringify(data) }) : new Event(name)); }
        close() {}
        addEventListener(name: string, handler: (event: Event) => void) { this.heard.set(name, handler); }
        removeEventListener() {}
      });
      vi.stubGlobal("ResizeObserver", class { constructor(readonly resized: () => void) {} observe() { this.resized(); } disconnect() {} });
      vi.stubGlobal("createImageBitmap", async () => ({ width: 1280, height: 720, close() {} }));
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 800, height: 500 } as DOMRect);
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage() {} } as never);
    });
    const goOn = async (seconds: number) => { for (let at = 0; at < seconds * 4; at++) await pass(250); };
    const says = () => document.body.textContent;
    const showsThePage = () => document.querySelector('[data-local-browser-surface="painted"]') !== null;

    it("gets no answer for half a minute says so, and keeps trying until a picture comes", async () => {
      server = "is away";
      await showTab();
      await goOn(5);
      expect(says()).toContain("Connecting…");
      for (const wait of [28, 5, 30, 60]) {
        await goOn(wait);
        expect(says()).toContain("Workshop didn't answer. Trying again…");
        expect(says()).not.toContain("Connecting…");
      }
      server = "shows the page";
      await goOn(20);
      expect(showsThePage()).toBe(true);
      expect(says()).not.toContain("Trying again…");
    });

    it("loses its connection once keeps the last picture, says it connects again, and shows the page again", async () => {
      server = "shows the page";
      vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,LAST");
      await showTab();
      await goOn(1);
      expect(showsThePage()).toBe(true);
      expect(says()).not.toContain("Connecting…");
      act(() => views[0]!.hears("error"));
      expect(showsThePage()).toBe(false);
      expect([...browser()!.querySelectorAll("img")].map(({ src }) => src)).toContain("data:image/jpeg;base64,LAST");
      expect(says()).toContain("Connecting…");
      await goOn(2);
      expect(showsThePage()).toBe(true);
      expect(says()).not.toContain("Connecting…");
    });

    it("is refused gives the reason and leaves it there, and tries again when the person comes back to the window", async () => {
      server = "refuses";
      await showTab();
      await goOn(60);
      expect(says()).toContain(REFUSED);
      expect(says()).not.toContain("didn't answer");
      expect(views).toHaveLength(1);
      server = "shows the page";
      act(() => { window.dispatchEvent(new Event("focus")); });
      await goOn(1);
      expect(showsThePage()).toBe(true);
    });

    it("was refused tries again when the bot goes on in a new tab", async () => {
      server = "refuses";
      await showTab();
      await goOn(1);
      server = "shows the page";
      await hears(using("tab"));
      await goOn(1);
      expect(showsThePage()).toBe(true);
    });

    it("ends because the unused browser closed only connects again", async () => {
      server = "shows the page";
      await showTab();
      await goOn(1);
      expect(showsThePage()).toBe(true);
      act(() => views[0]!.hears("error", { retryable: false, asleep: true, message: "This browser closed." }));
      expect(says()).toContain("Connecting…");
      await goOn(4);
      expect(showsThePage()).toBe(true);
    });

    const reload = async () => {
      server = "shows the page";
      await showTab();
      await goOn(1);
      act(() => browser()!.querySelector<HTMLElement>('[aria-label="Reload page"]')!.click());
      await goOn(1);
    };
    const NOT_SENT = "Nova was busy, so that wasn’t sent. Try again.";

    it("is pressed while a step of the bot runs says for a few seconds that the press wasn't sent", async () => {
      stepRuns = true;
      await reload();
      expect(pressed).not.toContain("reload");
      expect(says()).toContain(NOT_SENT);
      await goOn(8);
      expect(says()).not.toContain(NOT_SENT);
    });

    it("is pressed between two steps passes the press on without a word", async () => {
      await reload();
      expect(pressed).toContain("reload");
      expect(says()).not.toContain(NOT_SENT);
    });
  });

  it("waits with the change while the person types in the view", async () => {
    await showTab();
    act(() => { browser()!.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true })); });
    await hears(using("screen"));
    await pass(2_000);
    expect(browser()).not.toBeNull();
    await pass(2_000);
    expect(browser()).toBeNull();
    expect(screen()).not.toBeNull();
  });

  it("says so once the bot is done there", async () => {
    await showTab();
    await hears(null);
    expect(document.body.textContent).toBe("Nova isn't using a computer now.");
  });

  it.each([
    ["in its app", "This is the computer you're at."],
    ["on a phone", "Open the Tako app on a computer to watch."],
  ])("doesn't mirror the computer Tako runs on, seen %s", async (where, says) => {
    if (where === "on a phone") delete window.takoDesktop;
    now = using("screen");
    workshop.self = true;
    await showTab();
    workshop.self = false;
    expect(screen()).toBeNull();
    expect(document.body.textContent).toContain(says);
  });
});

it("offers one tab for the bot's work there, named after the computer", async () => {
  await show([createElement(BrowserOffers, { key: "browser", bot: nova }), createElement(ComputerOffers, { key: "computer", bot: nova })],
    { config: { features: { browser: true } } as AppState["config"] });
  expect([...document.querySelectorAll("button")].map((offer) => offer.textContent)).toEqual(["ComputerWorkshop"]);
});

it("offers no second tab while the bot's Browser tab, which shows the same work, is open", async () => {
  const chats = { nova: { tabs: [{ kind: "browser" as const, botId: nova.id }], front: "bot", visited: [], open: true, expanded: false } };
  await show([createElement(BrowserOffers, { key: "browser", bot: nova }), createElement(ComputerOffers, { key: "computer", bot: nova })], { rightSide: { ...emptyRightSide, chats } });
  expect(document.querySelectorAll("button")).toHaveLength(0);
});
