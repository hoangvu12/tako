// @vitest-environment happy-dom
// The live desktop's own lifecycle, with the connection played by the test.
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { MobilePlatform } from "@/mobile/platform";

type Events = { connected(): void; disconnected(): void; clipboard?(text: string): void };
const fixture = vi.hoisted(() => ({
  attempts: [] as Array<{ target: string; events: Events; screen: HTMLElement; client: { focus: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; viewOnly: boolean; focusOnClick: boolean } }>,
  refuse: false,
  typed: [] as string[],
  pasted: [] as string[],
}));
vi.mock("@/lib/desktop-connection", async (importOriginal) => ({
  isPasteShortcut: (await importOriginal<typeof import("@/lib/desktop-connection")>()).isPasteShortcut,
  connectDesktop: async (screen: HTMLElement, target: string, options: { events: Events }) => {
    if (fixture.refuse) throw new Error("unreachable");
    // noVNC's canvas: the desktop's own size, focusable, and the guest's cursor painted on it
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 800;
    canvas.tabIndex = -1;
    canvas.style.cursor = "none";
    screen.append(canvas);
    const client = { focus: vi.fn(() => canvas.focus()), disconnect: vi.fn(), viewOnly: false, focusOnClick: true };
    fixture.attempts.push({ target, events: options.events, client, screen });
    return client;
  },
  typeOnDesktop: (_client: unknown, text: string) => fixture.typed.push(text),
  pasteOnDesktop: (_client: unknown, text: string) => fixture.pasted.push(text),
  copyFromDesktop: () => {},
  desktopSize: () => ({ width: 1280, height: 800 }),
  pointerOnDesktop: () => {},
}));
vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useCaptionChrome: () => ({ padClass: undefined, dragProps: {}, noDragStyle: undefined }),
  useDesktopCapabilities: () => ({ ready: true, capabilities: { windowChrome: "native" } }),
}));

const { LiveDesktop } = await import("./LiveDesktop");
const { publishBotPointer } = await import("@/lib/bot-pointer");
const { PlatformContext } = await import("@/mobile/platform");
let root: Root;
let props: Parameters<typeof LiveDesktop>[0];
const draw = (patch: Partial<typeof props> = {}) => {
  props = { ...props, ...patch };
  flushSync(() => root.render(createElement(LiveDesktop, props)));
};
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const state = () => document.querySelector<HTMLElement>("[data-live-desktop]")?.dataset.state;
const button = (label: string) => [...document.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label || candidate.getAttribute("aria-label") === label);

beforeEach(async () => {
  fixture.attempts = [];
  fixture.refuse = false;
  fixture.typed = [];
  fixture.pasted = [];
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  props = {
    target: "vps/scout", threadId: "thread", name: "Scout", poster: null, expanded: false,
    onExpandedChange: vi.fn(), onHandBack: vi.fn(), handingBack: false, onUnreachable: vi.fn(),
  };
  draw();
  await settle();
});
afterEach(() => {
  root.unmount();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("the live desktop", () => {
  it("takes the keyboard once the desktop answers", () => {
    expect(state()).toBe("connecting");
    flushSync(() => fixture.attempts[0]!.events.connected());
    expect(state()).toBe("connected");
    expect(fixture.attempts[0]!.client.focus).toHaveBeenCalled();
  });

  it("a desktop that never answers is reported, so the computer goes back to the bot", () => {
    flushSync(() => fixture.attempts[0]!.events.disconnected());
    expect(props.onUnreachable).toHaveBeenCalledTimes(1);
  });

  it("a connection the server refuses is reported the same way", async () => {
    root.unmount();
    fixture.refuse = true;
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    draw({ onUnreachable: vi.fn() });
    await settle();
    expect(props.onUnreachable).toHaveBeenCalledTimes(1);
  });

  it("a drop mid-session reconnects once and reports an exhausted recovery", async () => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    flushSync(() => fixture.attempts[0]!.events.connected());
    flushSync(() => fixture.attempts[0]!.events.disconnected());
    expect(state()).toBe("disconnected");
    expect(props.onUnreachable).not.toHaveBeenCalled();
    await wait(1_200);
    expect(fixture.attempts).toHaveLength(2);
    expect(fixture.attempts[0]!.client.disconnect).toHaveBeenCalled();
    flushSync(() => fixture.attempts[1]!.events.disconnected());
    await wait(1_500);
    expect(fixture.attempts, "no endless reconnect loop").toHaveLength(2);
    expect(props.onUnreachable).toHaveBeenCalledTimes(1);
    flushSync(() => button("Reconnect")!.click());
    await settle();
    expect(fixture.attempts).toHaveLength(3);
  });

  it("watching, taking control and handing back reuse one connection without granting input while watching", async () => {
    draw({ viewOnly: true });
    await settle();
    const client = fixture.attempts[0]!.client;
    flushSync(() => fixture.attempts[0]!.events.connected());
    expect(client.viewOnly).toBe(true);
    expect(client.focusOnClick).toBe(false);
    expect(client.focus).not.toHaveBeenCalled();
    draw({ viewOnly: false });
    expect(client.viewOnly).toBe(false);
    expect(client.focusOnClick).toBe(true);
    expect(client.focus).toHaveBeenCalled();
    draw({ viewOnly: true });
    expect(client.viewOnly).toBe(true);
    expect(client.focusOnClick).toBe(false);
    expect(fixture.attempts).toHaveLength(1);
  });

  it("ignores a previous desktop's late events and reports a new desktop that never answered", async () => {
    const first = fixture.attempts[0]!;
    flushSync(() => first.events.connected());
    draw({ target: "vps/second", threadId: "second-thread" });
    await settle();
    expect(state()).toBe("connecting");
    flushSync(() => first.events.disconnected());
    flushSync(() => first.events.connected());
    expect(state()).toBe("connecting");
    expect(props.onUnreachable).not.toHaveBeenCalled();
    flushSync(() => fixture.attempts[1]!.events.disconnected());
    expect(props.onUnreachable).toHaveBeenCalledTimes(1);
  });

  it("closes its connection when it goes away", () => {
    const client = fixture.attempts[0]!.client;
    root.unmount();
    expect(client.disconnect).toHaveBeenCalled();
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  it("opens on click the moment the screen shows, before its first frame, and spins Take control while it is asked", () => {
    const open = vi.fn();
    draw({ viewOnly: true, onOpenPreview: open, onTakeControl: vi.fn() });
    // still connecting: the screen is clickable already
    expect(button("Open")!.disabled).toBe(false);
    flushSync(() => button("Open")!.click());
    expect(open).toHaveBeenCalledTimes(1);
    flushSync(() => fixture.attempts[0]!.events.connected());
    draw({ expanded: true, taking: true });
    const take = button("Take control")!;
    expect(take.disabled).toBe(true);
    expect(take.querySelector("[data-computer-taking]")).not.toBeNull();
    draw({ taking: false });
    expect(button("Take control")!.disabled).toBe(false);
    expect(document.querySelector("[data-computer-taking]")).toBeNull();
  });

  it("opens the original viewer read-only and enables input only through its control button", () => {
    const open = vi.fn();
    const take = vi.fn();
    draw({ viewOnly: true, onOpenPreview: open, onTakeControl: take });
    flushSync(() => fixture.attempts[0]!.events.connected());
    flushSync(() => button("Open")!.click());
    expect(open).toHaveBeenCalledTimes(1);
    expect(take).not.toHaveBeenCalled();
    draw({ expanded: true });
    expect(document.querySelector("[data-computer-control=watching]")).not.toBeNull();
    expect(fixture.attempts[0]!.client.viewOnly).toBe(true);
    expect(button("keyboard")).toBeUndefined();
    expect(document.querySelector("header")).toBeNull();
    flushSync(() => button("Take control")!.click());
    expect(take).toHaveBeenCalledTimes(1);
    draw({ viewOnly: false });
    expect(fixture.attempts[0]!.client.viewOnly).toBe(false);
    expect(document.querySelector("[data-computer-control=held]")).not.toBeNull();
    expect(fixture.attempts).toHaveLength(1);
    draw({ viewOnly: true });
    expect(fixture.attempts[0]!.client.viewOnly).toBe(true);
    expect(document.querySelector("[data-computer-control=watching]")).not.toBeNull();
  });

  it("shows the bot waking up until the first frame, never a connecting line, and reports the screen's shape", async () => {
    const sizes: Array<[number, number]> = [];
    root.unmount();
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    draw({ viewOnly: true, waking: (expanded) => createElement("div", { "data-test-waking": String(expanded) }, "Scout is waking up"), onScreenSize: (width, height) => sizes.push([width, height]) });
    await settle();
    const attempt = fixture.attempts.at(-1)!;
    expect(document.querySelector("[data-test-waking]")?.getAttribute("data-test-waking")).toBe("false");
    expect(document.body.textContent).not.toMatch(/connecting/i);
    flushSync(() => attempt.events.connected());
    expect(document.querySelector("[data-test-waking]")).toBeNull();
    expect(sizes).toEqual([[1280, 800]]);
    draw({ expanded: true });
    expect(document.querySelector<HTMLElement>("[data-computer-frame]")!.style.aspectRatio).toMatch(/^1\.6\b/);
  });

  it("marks the screen while watching so the person's pointer takes its own watching or control shape over it", () => {
    const screen = () => document.querySelector<HTMLElement>("[data-live-desktop-screen]")!;
    draw({ viewOnly: true });
    expect(screen().hasAttribute("data-watching")).toBe(true);
    draw({ viewOnly: false });
    expect(screen().hasAttribute("data-watching")).toBe(false);
    const rule = readFileSync("apps/web/src/components/organisms/computers/computer-fullscreen.css", "utf8");
    expect(rule).toContain("[data-live-desktop-screen][data-watching] canvas");
    expect(rule).toContain("[data-live-desktop-screen]:not([data-watching]) canvas");
    // both are custom ring cursors centred on their hotspot, with a plain fallback
    expect(rule.match(/url\("data:image\/svg\+xml,[^"]*"\) 10 10, (default|crosshair) !important/g)).toHaveLength(2);
  });

  it("pastes the person's clipboard into the desktop in control, and never while watching", () => {
    const paste = (text: string) => {
      const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
      Object.defineProperty(event, "clipboardData", { value: { getData: (type: string) => type === "text/plain" ? text : "" } });
      document.activeElement!.dispatchEvent(event);
      return event;
    };
    draw({ viewOnly: true });
    flushSync(() => fixture.attempts[0]!.events.connected());
    const canvas = fixture.attempts[0]!.screen.querySelector("canvas")!;
    canvas.focus();
    expect(paste("watching").defaultPrevented).toBe(false);
    expect(fixture.pasted).toEqual([]);
    draw({ viewOnly: false });
    expect(document.activeElement).toBe(canvas);
    const reachedGuest = vi.fn();
    canvas.addEventListener("keydown", reachedGuest);
    const shortcut = new KeyboardEvent("keydown", { key: "v", code: "KeyV", metaKey: navigator.userAgent.includes("Mac"), ctrlKey: !navigator.userAgent.includes("Mac"), bubbles: true, cancelable: true });
    canvas.dispatchEvent(shortcut);
    expect(reachedGuest, "the shortcut itself never reaches the guest").not.toHaveBeenCalled();
    expect(shortcut.defaultPrevented, "the browser's own paste still follows").toBe(false);
    expect(paste("pasted from the mac").defaultPrevented).toBe(true);
    expect(fixture.pasted).toEqual(["pasted from the mac"]);
    canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", bubbles: true }));
    expect(reachedGuest).toHaveBeenCalledTimes(1);
  });

  it("in control, what the person copies on the desktop reaches their own clipboard", () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText, readText: vi.fn() } });
    try {
      draw({ viewOnly: true });
      flushSync(() => fixture.attempts[0]!.events.connected());
      fixture.attempts[0]!.events.clipboard?.("seen while watching");
      draw({ viewOnly: false });
      fixture.attempts[0]!.events.clipboard?.("copied on the desktop");
      expect(writeText.mock.calls).toEqual([["copied on the desktop"]]);
    } finally {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  describe("Copy on the phone", () => {
    let onPhone: string, isRefused: boolean, draw: (target: string) => Promise<void>;
    const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    const desktop = () => fixture.attempts.at(-1)!.events;
    const copies = (text: string, on = desktop()) => act(async () => on.clipboard!(text));
    const pressCopy = () => act(async () => { document.querySelector<HTMLElement>("[data-takeover-clipboard]")!.click(); });
    const seen = () => [document.querySelector("[data-takeover-toast]")?.textContent, onPhone];
    beforeEach(async () => {
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      vi.useFakeTimers();
      onPhone = "my own words";
      isRefused = false;
      const platform = {
        kind: "android", native: true, appVersion: "test", deviceName: () => "Phone", haptic: () => {}, openExternal: async () => {},
        prefs: { get: async () => null, set: async () => {}, remove: async () => {} }, secrets: { get: async () => null, set: async () => {}, remove: async () => {} },
        setStatusBar: () => {}, setAppearance: () => {}, orientation: { allowLandscape: () => {}, rotate: () => {} }, showMenu: async () => "copy",
        writeClipboard: async (text: string) => { if (!isRefused) onPhone = text; return !isRefused; },
      } as unknown as MobilePlatform;
      draw = async (target) => {
        await act(async () => root.render(createElement(PlatformContext.Provider, { value: platform }, createElement(LiveDesktop, { ...props, target, expanded: true }))));
        await act(async () => desktop().connected());
      };
      await draw("local/shared");
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it("copies nothing older when nothing is selected", async () => {
      await copies("copied an hour ago");
      onPhone = "my own words";
      await pressCopy();
      await wait(1_500);
      expect(seen()).toEqual(["Nothing selected to copy", "my own words"]);
    });

    it("waits for a slow screen, and a second press meanwhile changes nothing", async () => {
      await pressCopy();
      await wait(1_000);
      await pressCopy();
      expect(seen()).toEqual([undefined, "my own words"]);
      await copies("a slow answer");
      expect(seen()).toEqual(["Copied to phone", "a slow answer"]);
      await wait(1_500);
      expect(seen()).toEqual(["Copied to phone", "a slow answer"]);
    });

    it("takes no answer from the screen that was open before", async () => {
      const before = desktop();
      await pressCopy();
      await draw("vps/second");
      await pressCopy();
      await copies("words from the other screen", before);
      expect(seen()).toEqual([undefined, "my own words"]);
      await copies("words from this screen");
      expect(seen()).toEqual(["Copied to phone", "words from this screen"]);
    });

    it("says when the phone refused the copy", async () => {
      isRefused = true;
      await pressCopy();
      await copies("refused words");
      expect(seen()).toEqual(["Could not copy", "my own words"]);
    });
  });

  it("draws the bot's pointer where it acts while watching, scaled to the picture, and none once a person drives", async () => {
    const fit = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return (this instanceof HTMLCanvasElement ? { left: 10, top: 20, width: 640, height: 400 } : { left: 0, top: 0, width: 660, height: 440 }) as DOMRect;
    });
    const sized = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(640);
    const ink = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ clearRect() {}, putImageData() {} } as never);
    vi.stubGlobal("ImageData", class {});
    document.documentElement.dataset.reducedMotion = "true";
    const middles = () => [...document.querySelectorAll<HTMLCanvasElement>("[data-bot-pointer] canvas")].filter(({ style }) => style.visibility === "visible")
      .map(({ width, style }) => /translate\((\S+)px, (\S+)px\)/.exec(style.transform)!.slice(1).map((at) => Number(at) + width / 2));
    try {
      draw({ viewOnly: true, botId: "bot-1", bot: { color: "blue" } });
      flushSync(() => fixture.attempts[0]!.events.connected());
      await settle();
      expect(middles()).toEqual([]);
      publishBotPointer({ kind: "computer-pointer", botId: "another-bot", x: 0, y: 0, phase: "move" });
      expect(middles()).toEqual([]);
      publishBotPointer({ kind: "computer-pointer", botId: "bot-1", x: 640, y: 400, phase: "move" });
      await vi.waitFor(() => expect(middles()).toEqual([[330, 220]]));
      draw({ viewOnly: false });
      expect(middles()).toEqual([]);
    } finally {
      fit.mockRestore();
      sized.mockRestore();
      ink.mockRestore();
      vi.unstubAllGlobals();
      delete document.documentElement.dataset.reducedMotion;
    }
  });
});
