// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { PreviewStreamControl, PreviewStreamInput } from "@/lib/browser-stream-client";
import { START_PAGE } from "@/components/bot-panel/LocalBrowser";
import { opensBrowserTakeoverDirectly, PhoneBrowserTakeover } from "./PhoneBrowserTakeover";
import { PlatformContext, type MobilePlatform } from "./platform";

const sent: PreviewStreamInput[] = [];
const take = vi.fn(async () => ({ waited: false }));
const release = vi.fn(async () => {});
const client = {
  send: () => true,
  stop: () => {},
  transport: { send: (input: PreviewStreamInput) => { sent.push(input); }, drain: async () => {}, settle: async () => {}, size: () => 0, stopped: () => false, take, release },
};
let surfaceProps: {
  onClient?: (client: unknown) => void;
  onControl?: (control: PreviewStreamControl | null) => void;
  onMessage?: (message: Readonly<Record<string, unknown>>) => void;
  onConnectedChange?: (connected: boolean) => void;
  input?: (input: PreviewStreamInput) => void;
} = {};

vi.mock("@/state/store", () => ({
  api: vi.fn(),
  useStore: () => ({ state: { config: {}, computerControl: {} } }),
}));

vi.mock("@/components/browser/StreamSurface", () => ({
  StreamSurface: (props: typeof surfaceProps) => {
    surfaceProps = props;
    return createElement("div", { "data-testid": "stub-stream-surface" });
  },
}));

vi.mock("./ScreenTrackpad", () => ({
  ScreenTrackpad: () => null,
}));

let shellProps: { onExit?: () => void } = {};
vi.mock("./PhoneTakeoverViewer", () => ({
  PhoneTakeoverShell: (props: { onExit?: () => void; frame?: unknown; toast?: string | null }) => {
    shellProps = props;
    return createElement("div", { "data-testid": "stub-takeover-shell" }, props.frame as never, props.toast);
  },
}));

afterEach(() => {
  sent.length = 0;
  vi.clearAllMocks();
  surfaceProps = {};
  shellProps = {};
  document.body.innerHTML = "";
});

const stubPlatform = {
  kind: "ios",
  native: true,
  appVersion: "1.5",
  deviceName: () => "iPhone",
  haptic: () => {},
  openExternal: async () => {},
  prefs: { get: async () => null, set: async () => {} },
} as unknown as MobilePlatform;

const stubBot = {
  id: "b1",
  name: "Micro",
  threadId: "t1",
} as never;

describe("opensBrowserTakeoverDirectly", () => {
  it("opens directly for local Mac/PC bots using auto (undefined), local, or browser computer modes", () => {
    expect(opensBrowserTakeoverDirectly({ id: "b1" }, {})).toBe(true);
    expect(opensBrowserTakeoverDirectly({ id: "b1", computer: undefined }, {})).toBe(true);
    expect(opensBrowserTakeoverDirectly({ id: "b1", computer: "local" }, {})).toBe(true);
    expect(opensBrowserTakeoverDirectly({ id: "b1", computer: "browser" }, {})).toBe(true);
  });

  it("falls back to the computer sheet for disabled, off, VM, or cloud desktop bots unless browser help is active", () => {
    expect(opensBrowserTakeoverDirectly({ id: "b1", browser: false }, {})).toBe(false);
    expect(opensBrowserTakeoverDirectly({ id: "b1", computer: "off" }, {})).toBe(false);
    expect(opensBrowserTakeoverDirectly({ id: "b1", computer: "vm" }, {})).toBe(false);
    // a ready NAS desktop picked on a Mac or PC host opens that desktop, not the browser
    expect(opensBrowserTakeoverDirectly({ id: "b1", computer: "cloud" }, { config: { vps: { configured: true } } })).toBe(false);
    expect(opensBrowserTakeoverDirectly({ id: "b1", computer: "cloud", vpsAlias: "nas" }, {})).toBe(false);
    // with no desktop of its own yet, "cloud" on this computer still opens the browser
    expect(opensBrowserTakeoverDirectly({ id: "b1", computer: "cloud" }, {})).toBe(true);
    expect(opensBrowserTakeoverDirectly(
      { id: "b1", computer: "cloud" },
      { config: { vps: { configured: true } }, computerControl: { b1: { help: { place: "browser" } } } },
    )).toBe(true);
  });
});

describe("PhoneBrowserTakeover direct launch", () => {
  it("takes control, opens the start page when the browser starts blank, and releases control on exit", async () => {
    const onClose = vi.fn();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      flushSync(() => root.render(createElement(
        PlatformContext.Provider,
        { value: stubPlatform },
        createElement(PhoneBrowserTakeover, { bot: stubBot, signIn: null, onClose }),
      )));

      flushSync(() => {
        surfaceProps.onClient?.(client);
        surfaceProps.onControl?.({ canOperate: true, controller: "unclaimed", owned: false } as PreviewStreamControl);
        surfaceProps.onConnectedChange?.(true);
      });
      await vi.waitFor(() => expect(take).toHaveBeenCalledOnce());

      flushSync(() => {
        surfaceProps.onMessage?.({ type: "tabs", tabs: [{ tabId: "tab-1", url: "about:blank", title: "", active: true }] });
      });
      await vi.waitFor(() => expect(sent).toContainEqual({ type: "navigate", url: START_PAGE }));

      flushSync(() => shellProps.onExit?.());
      await vi.waitFor(() => expect(release).toHaveBeenCalledOnce());
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      root.unmount();
    }
  });

  it("keeps the existing page when the browser already has a real tab open", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      flushSync(() => root.render(createElement(
        PlatformContext.Provider,
        { value: stubPlatform },
        createElement(PhoneBrowserTakeover, { bot: stubBot, signIn: null, onClose: () => {} }),
      )));

      flushSync(() => {
        surfaceProps.onClient?.(client);
        surfaceProps.onConnectedChange?.(true);
        surfaceProps.onMessage?.({ type: "tabs", tabs: [{ tabId: "tab-1", url: "https://example.com", title: "Example", active: true }] });
      });
      flushSync(() => { surfaceProps.onMessage?.({ type: "tabs", tabs: [{ tabId: "tab-1", url: "about:blank", title: "", active: true }] }); });
      await vi.waitFor(() => expect(take).toHaveBeenCalledOnce());
      expect(sent).toEqual([]);
    } finally {
      root.unmount();
    }
  });

  it.each([
    ["while a step of the bot runs says that the press wasn't sent", true, [], "Micro was busy, so that wasn’t sent. Try again."],
    ["between two steps passes the press on without a word", false, [{ type: "reload" }], ""],
  ])("pressed %s", async (_when, waited, passedOn, says) => {
    take.mockResolvedValueOnce({ waited });
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    try {
      flushSync(() => root.render(createElement(
        PlatformContext.Provider,
        { value: stubPlatform },
        createElement(PhoneBrowserTakeover, { bot: stubBot, signIn: null, onClose: () => {} }),
      )));
      flushSync(() => {
        surfaceProps.onClient?.(client);
        surfaceProps.input?.({ type: "reload" });
      });
      await vi.waitFor(() => expect([sent, document.body.textContent]).toEqual([passedOn, says]));
    } finally {
      root.unmount();
    }
  });
});
