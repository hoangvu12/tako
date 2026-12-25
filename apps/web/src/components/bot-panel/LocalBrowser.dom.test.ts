// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const f = vi.hoisted(() => ({
  open: false,
  closed: null as null | { at: number; tabs: Array<{ title: string; url: string; image: string | null }> },
  sent: [] as unknown[],
  dispatched: [] as unknown[],
  closes: [] as Array<[string, string | undefined]>,
  signInFocus: null as null | { botId: string; messageId: string; url: string; site: string; place: "browser" | "cloud" | "vm" | "local"; requestId: number; consumed: boolean },
  computerControl: {} as Record<string, { held: boolean; helpReason: string | null; help?: { botId: string; threadId: string; messageId: string; site: string; place: "browser" | "cloud" | "vm" | "local" } | null }>,
  takes: 0,
  focusCalls: 0,
  surface: null as null | {
    onMessage: (message: Record<string, unknown>) => void;
    onFirstFrame: () => void;
    onControl?: (control: unknown) => void;
    quietNotice?: (message: string) => boolean;
  },
}));
const dispatchMock = (action: unknown) => { f.dispatched.push(action); };
vi.mock("@/state/store", () => ({
  useStore: () => ({
    state: {
      config: {},
      signInFocus: f.signInFocus,
      computerControl: f.computerControl,
    },
    dispatch: dispatchMock,
  }),
  api: vi.fn(),
}));
vi.mock("../Avatar", () => ({ BotAvatar: () => null }));
vi.mock("@/lib/local-browser", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/local-browser")>(),
  useLocalBrowser: () => ({ open: f.open, closed: f.closed, known: true }),
  closeLocalBrowser: async (botId: string, threadId: string | undefined) => { f.closes.push([botId, threadId]); return true; },
}));
vi.mock("../browser/StreamSurface", async () => {
  const { createElement, useEffect, useImperativeHandle } = await import("react");
  return {
    StreamSurface: (props: {
      ref?: unknown;
      onClient: (client: unknown) => void;
      onControl?: (control: unknown) => void;
      onConnectedChange: (on: boolean) => void;
      onMessage: (message: Record<string, unknown>) => void;
      onFirstFrame: () => void;
      quietNotice?: (message: string) => boolean;
    }) => {
      useImperativeHandle(props.ref as never, () => ({ canvas: () => null, focusPage: () => { f.focusCalls++; } }), []);
      useEffect(() => {
        const send = (input: unknown) => { f.sent.push(input); return true; };
        props.onClient({
          send,
          stop: () => {},
          transport: { send, drain: async () => {}, settle: async () => {}, size: () => 0, stopped: () => false, take: async () => { f.takes++; return { waited: false }; }, release: async () => {} },
        });
        props.onControl?.({ canOperate: true, controller: "unclaimed", generation: 1, dialog: null });
        props.onConnectedChange(true);
      }, []);
      f.surface = { onMessage: props.onMessage, onFirstFrame: props.onFirstFrame, onControl: props.onControl, quietNotice: props.quietNotice };
      return createElement("canvas");
    },
  };
});
import { t } from "@/lib/i18n";
import { LocalBrowserSection } from "./LocalBrowser";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BOT = { id: "b1", name: "Nova", threadId: "t1", browser: true } as never;
const TABS = [
  { tabId: "a", title: "Lisbon to Sintra", url: "https://www.cp.pt/en/tickets", active: true },
  { tabId: "b", title: "Pena Palace tickets", url: "https://www.parquesdesintra.pt/en", active: false },
  { tabId: "c", title: "Guesthouse Graça", url: "https://www.booking.com/hotel/graca", active: false },
];

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  f.open = true; f.closed = null; f.sent = []; f.dispatched = []; f.closes = []; f.signInFocus = null; f.computerControl = {}; f.takes = 0; f.focusCalls = 0; f.surface = null;
  delete document.documentElement.dataset.mobileApp;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); delete document.documentElement.dataset.mobileApp; vi.useRealTimers(); });

const q = <T extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<T>(selector);
const render = (props: Record<string, unknown> = {}, options: { onlyWhileOpen?: boolean; wide?: boolean } = {}) => act(async () => { root.render(createElement(LocalBrowserSection, { ...options, bot: { ...(BOT as object), ...props } as never })); });
const taken = () => new Promise((resolve) => setTimeout(resolve));
const message = (value: Record<string, unknown>) => act(async () => { f.surface!.onMessage(value); await taken(); });
const click = (selector: string) => act(async () => { q(selector)!.click(); await taken(); });

describe("the compact browser in the Computer tab", () => {
  it("shows only an open browser when it accompanies a computer screen", async () => {
    f.open = false;
    await render({}, { onlyWhileOpen: true });
    expect(host.textContent).toBe("");
    f.open = true;
    await render({}, { onlyWhileOpen: true });
    expect(q("[data-local-browser-toolbar]")).not.toBeNull();
    f.open = false;
    await render({}, { onlyWhileOpen: true });
    expect(host.textContent).toBe("");
  });

  it("at the panel's width shows only the address row and the page: no tabs, no new tab, no titles", async () => {
    await render();
    await message({ type: "tabs", tabs: TABS });
    for (const gone of ["[data-local-browser-strip]", "[data-local-browser-tab]", "[data-local-browser-action=new-tab]"]) expect(q(gone), gone).toBeNull();
    expect(host.textContent).not.toContain("Pena Palace tickets");
    expect(q("[data-local-browser-toolbar]")).not.toBeNull();
  });

  it("in its own tab, shows the bot's tabs, and selects, closes and opens tabs through the browser", async () => {
    await render({}, { wide: true });
    await message({ type: "tabs", tabs: TABS });
    const tabs = [...host.querySelectorAll<HTMLElement>("[data-local-browser-tab]")];
    expect(tabs.map((tab) => tab.querySelector("[dir=auto]")?.textContent)).toEqual(["Lisbon to Sintra", "Pena Palace tickets", "Guesthouse Graça"]);
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");

    await click('[data-local-browser-tab="b"]');
    expect(f.sent.at(-1)).toEqual({ type: "tabSelect", tabId: "b" });
    // chosen at once, before the browser answers
    expect(q('[data-local-browser-tab="b"]')!.getAttribute("aria-selected")).toBe("true");

    await click('[data-local-browser-tab-close="c"]');
    expect(f.sent.at(-1)).toEqual({ type: "tabClose", tabId: "c" });
    expect(q('[data-local-browser-tab="c"]')).toBeNull();

    await click("[data-local-browser-action=new-tab]");
    expect(f.sent.at(-1)).toEqual({ type: "tabNew", url: "https://www.google.com/" });
  });

  it("offers Back and Forward while the page has somewhere to go, and goes there", async () => {
    await render();
    await message({ type: "tabs", tabs: TABS });
    const disabled = () => ["back", "forward"].map((name) => q<HTMLButtonElement>(`[data-local-browser-action=${name}]`)!.disabled);
    expect(disabled()).toEqual([true, true]);
    await message({ type: "history", canGoBack: true, canGoForward: false });
    expect(disabled()).toEqual([false, true]);
    await click("[data-local-browser-action=back]");
    expect(f.sent.at(-1)).toEqual({ type: "history", delta: -1 });
    await message({ type: "history", canGoBack: false, canGoForward: true });
    expect(disabled()).toEqual([true, false]);
  });

  it("opens a browser the person started on Google once, as its own step: a failure there is never a toast", async () => {
    f.open = false;
    await render();
    await click("[data-local-browser-action=start]");
    await message({ type: "tabs", tabs: [{ tabId: "t1", title: "", url: "about:blank", active: true }] });
    expect(f.sent).toEqual([{ type: "navigate", url: "https://www.google.com/" }]);
    expect(f.surface!.quietNotice?.("The browser could not do that. Try again."), "its own step's failure").toBe(true);
    expect(f.surface!.quietNotice?.("The browser could not do that. Try again."), "a person's next one shows").toBe(false);
    await message({ type: "tabs", tabs: [{ tabId: "t1", title: "", url: "about:blank", active: true }] });
    expect(f.sent, "only once").toHaveLength(1);
  });

  it("never navigates the bot's own browser, revealed, shown again or between tabs", async () => {
    // the bot's browser revealed as its turn starts: a blank tab is the one it is about to load
    await render();
    await message({ type: "tabs", tabs: [{ tabId: "t1", title: "", url: "about:blank", active: true }] });
    await message({ type: "tabs", tabs: [{ tabId: "t1", title: "X", url: "https://x.com/home", active: true }] });
    // shown again after the panel closed, or the Computer tab was left: a tab mid-load may report no address
    act(() => root.unmount());
    root = createRoot(host);
    await render();
    await message({ type: "tabs", tabs: [{ tabId: "t1", title: "", url: "", active: true }] });
    await message({ type: "tabs", tabs: [{ tabId: "t1", title: "X", url: "https://x.com/home", active: true }, { tabId: "t2", title: "", url: "about:blank", active: false }] });
    await render({}, { wide: true });
    await click('[data-local-browser-tab="t1"]');
    expect(f.sent.filter((input) => (input as { type: string }).type === "navigate")).toEqual([]);
  });

  it("leaves a browser that already has pages where it is", async () => {
    await render();
    await message({ type: "tabs", tabs: TABS });
    expect(f.sent).toEqual([]);
  });

  it("acts on no tab or page until this browser has said which tabs it has", async () => {
    await render();
    expect(q<HTMLButtonElement>("[data-local-browser-action=reload]")!.disabled, "a restarted browser numbers its tabs anew").toBe(true);
    await message({ type: "tabs", tabs: TABS });
    expect(q<HTMLButtonElement>("[data-local-browser-action=reload]")!.disabled).toBe(false);
  });

  it("keeps the page hidden until its first frame paints, so it never flashes black", async () => {
    await render();
    expect(q("[data-local-browser-surface]")!.className).toContain("opacity-0");
    await act(async () => { f.surface!.onFirstFrame(); });
    expect(q("[data-local-browser-surface]")!.className).not.toContain("opacity-0");
  });

  it("says that it connects until its first frame, and keeps a picture for the next time only from then on", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,PAGE");
    const chat = { threadId: "kept-picture" };
    const page = () => q("[data-local-browser-page]")!.textContent;
    const kept = () => q("[data-local-browser-kept]")?.getAttribute("src");
    const reopen = async () => { await act(async () => { root.render(null); }); await render(chat); };
    await render(chat);
    expect(page()).toBe("Connecting…");
    await reopen();
    expect([page(), kept()]).toEqual(["Connecting…", undefined]);
    await act(async () => { f.surface!.onFirstFrame(); });
    expect(page()).toBe("");
    await reopen();
    expect([page(), kept()]).toEqual(["", "data:image/jpeg;base64,PAGE"]);
    vi.restoreAllMocks();
  });

  it("shows the front tab's address, reloads, and goes to a typed address on Enter", async () => {
    await render();
    await message({ type: "tabs", tabs: TABS });
    expect(q<HTMLInputElement>("[data-local-browser-address]")!.value).toBe("cp.pt/en/tickets");
    await click("[data-local-browser-action=reload]");
    expect(f.sent.at(-1)).toEqual({ type: "reload" });

    const field = q<HTMLInputElement>("[data-local-browser-address]")!;
    await act(async () => { field.focus(); });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "example.com");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { q<HTMLFormElement>("[data-local-browser-toolbar]")!.requestSubmit(); });
    expect(f.sent.at(-1)).toEqual({ type: "navigate", url: "https://example.com/" });
  });

  it("says once what is wrong with a typed address, not that the browser couldn't close", async () => {
    await render();
    await message({ type: "tabs", tabs: TABS });
    const field = q<HTMLInputElement>("[data-local-browser-address]")!;
    await act(async () => { field.focus(); });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "file:///etc/hosts");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { q<HTMLFormElement>("[data-local-browser-toolbar]")!.requestSubmit(); });
    expect([...host.querySelectorAll("[role=alert]")].map((one) => one.textContent)).toEqual([t("browser.panel.enterAddress")]);
  });

  it("says the bot is browsing only while its turn acts in the browser, else that the browser is open", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await render({ busy: false });
    expect(q("[data-local-browser-status]")!.textContent).toBe("Browser open");
    await render({ busy: true, turnStartedAt: Date.now() - 1_000 });
    expect(q("[data-local-browser-status]")!.textContent).toBe("Browser open");
    vi.setSystemTime(Date.now() + 5_000);
    await message({ type: "tabs", tabs: TABS });
    expect(q("[data-local-browser-status]")!.textContent).toBe("Nova is browsing");
    await render({ busy: false });
    expect(q("[data-local-browser-status]")!.textContent).toBe("Browser open");
  });

  it("asks before closing the browser, and Cancel keeps it", async () => {
    await render();
    await message({ type: "tabs", tabs: TABS });
    await click("[data-local-browser-action=close]");
    expect(q("[data-local-browser-confirm]")!.textContent).toBe("Close the browser? Nova’s tabs are saved.CancelClose");
    await click("[data-local-browser-action=close-cancel]");
    expect(q("[data-local-browser-confirm]")).toBeNull();
    expect(f.closes).toEqual([]);

    await click("[data-local-browser-action=close]");
    await click("[data-local-browser-action=close-confirm]");
    expect(f.closes).toEqual([["b1", "t1"]]);
    expect(q("[data-local-browser=live]")).toBeNull();
    expect(q("[data-local-browser-action=start]")!.textContent).toBe("Start browser");
    expect(q("[data-local-browser-tab]"), "no tabs once it is closed").toBeNull();
  });

  it("shows only the pill while closed, never the tabs it closed with, however recent", async () => {
    f.open = false;
    f.closed = { at: Date.now() - 60_000, tabs: [{ title: "Lisbon to Sintra", url: "https://www.cp.pt/en/tickets", image: "/screen.jpg" }] };
    await render();
    expect(q("[data-local-browser=closed]")!.textContent).toBe("Start browser");
    for (const gone of ["[data-local-browser-closed-tab]", "[data-local-browser-recent]", "[data-local-browser-tab]", "[data-local-browser=last-screen]"]) expect(q(gone), gone).toBeNull();
    expect(host.textContent).not.toContain("Lisbon to Sintra");
  });

  it("starts the browser from the pill", async () => {
    f.open = false;
    await render();
    expect(q("[data-local-browser=live]")).toBeNull();
    await click("[data-local-browser-action=start]");
    expect(q("[data-local-browser=live]")).not.toBeNull();
    expect(f.surface).not.toBeNull();
  });

  it("opens as a tab of its own from Expand and from a click on the small page", async () => {
    await render();
    await click("[data-local-browser-action=expand]");
    await click("[data-local-browser-action=open-page]");
    const opened = { type: "openTab", tab: { kind: "browser", botId: "b1" } };
    expect(f.dispatched).toEqual([opened, opened]);
  });

  it("is directly interactive on phones with tabs and keyboard focus, without the desktop expand overlay", async () => {
    document.documentElement.dataset.mobileApp = "ios";
    await render();
    await message({ type: "tabs", tabs: TABS });
    const surface = q("[data-local-browser-surface]")!;
    expect(surface.className).not.toContain("pointer-events-none");
    expect(surface.hasAttribute("inert")).toBe(false);
    expect(q("[data-local-browser-action=open-page]")).toBeNull();
    expect(q("[data-local-browser-strip]")).not.toBeNull();
    await click("[data-local-browser-action=keyboard]");
    expect(f.focusCalls).toBe(1);
  });

  it("opens for a browser sign-in request, consumes signInFocus, shows the banner, and opens the URL only when blank", async () => {
    document.documentElement.dataset.mobileApp = "ios";
    f.open = false;
    f.signInFocus = { botId: "b1", messageId: "m1", url: "https://youtube.com/", site: "youtube.com", place: "browser", requestId: 4, consumed: false };
    f.computerControl = { b1: { held: false, helpReason: "sign in to youtube.com", help: { botId: "b1", threadId: "t1", messageId: "m1", site: "youtube.com", place: "browser" } } };
    await render();
    expect(q("[data-local-browser=live]")).not.toBeNull();
    expect(f.dispatched).toContainEqual({ type: "signInFocusConsumed", requestId: 4 });
    expect(q('[data-testid="sign-in-banner"]')).not.toBeNull();
    await message({ type: "tabs", tabs: [{ tabId: "t1", title: "", url: "about:blank", active: true }] });
    expect(f.sent).toContainEqual({ type: "navigate", url: "https://youtube.com/" });
  });

  it("takes the browser at once for a sign-in, and sends what the person does next", async () => {
    document.documentElement.dataset.mobileApp = "ios";
    f.signInFocus = { botId: "b1", messageId: "m2", url: "https://youtube.com/", site: "youtube.com", place: "browser", requestId: 5, consumed: false };
    await render();
    await message({ type: "tabs", tabs: [{ tabId: "t1", title: "YouTube", url: "https://www.youtube.com/", active: true }] });
    expect(f.takes).toBe(1);
    await click("[data-local-browser-action=reload]");
    expect(f.sent).toContainEqual({ type: "reload" });
  });
});
