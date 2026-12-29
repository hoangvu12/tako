// @vitest-environment happy-dom
// happy-dom runs no script in the frame, so the page is played by message events from the frame's window.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { BotEditorStore, type Message, type useStore } from "@/state/store";
import { addPointedChip, forgetPointedChips, takePointedChips, usePointedChips } from "@/lib/pointed-chips";
import type { AppPayload } from "../../../../../../packages/shared/app";
import { botHtmlDocument } from "../../../../../../packages/shared/app-frame/document";
import { POINT_LIMITS, POINTED_METHOD } from "../../../../../../packages/shared/app-frame/point";
import { createAppPool, type AppPool } from "./app-pool";
import { __resetImageCacheForTests } from "@/lib/image-cache";
import { AppMessage } from "./AppMessage";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { ESCAPE_METHOD } from "../../../../../../packages/shared/app-frame/page-signals";
import { pressEscape } from "@/testing/window-input";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const payload = (more: Partial<AppPayload> = {}): AppPayload => ({
  v: 1, source: "html", title: "Pricing", doc: "d0", rev: 0, bytes: 900, network: { connect: [], resources: [] }, ...more,
});
const row = (app: AppPayload): Message => ({ id: "a1", role: "bot", kind: "app", at: 1, text: "[App] Pricing", app });

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
const store = { state: {}, dispatch: vi.fn(), flushBotPatches: vi.fn(async () => null) } as unknown as ReturnType<typeof useStore>;

let host: HTMLDivElement;
let root: Root;
let pool: AppPool;
let newestRev = 0;

function Chips() {
  const chips = usePointedChips("t1");
  return createElement("output", { "data-chips": JSON.stringify(chips.map(({ id: _id, ...chip }) => chip)) });
}
const render = async (message: Message) => {
  await act(async () => {
    root.render(createElement(BotEditorStore, { value: store, children: [
      createElement(AppMessage, { key: "row", botId: "pepper", maker: { botId: "pepper", name: "Pepper" }, threadId: "t1", message, pool }),
      createElement(Chips, { key: "chips" }),
    ] }));
  });
  await settle();
};
const settle = () => act(async () => { for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
const card = () => host.querySelector<HTMLElement>("[data-app=a1]")!;
const overlay = () => document.querySelector<HTMLElement>("[data-page-fullscreen]");
const inlineFrame = () => card().querySelector<HTMLIFrameElement>("iframe")!;
const wideFrame = () => overlay()!.querySelector<HTMLIFrameElement>("iframe")!;
const button = (label: string, within: ParentNode = document) => Array.from(within.querySelectorAll<HTMLButtonElement>("button"))
  .find((element) => element.textContent?.trim() === label || element.getAttribute("aria-label") === label)!;
const click = (label: string, within?: ParentNode) => act(async () => { button(label, within).click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
const chips = () => JSON.parse(host.querySelector("[data-chips]")!.getAttribute("data-chips")!) as unknown[];
const documents = () => fetchMock.mock.calls.map(([path]) => new URL(path, "http://tako.test")).filter((url) => url.pathname.endsWith("/app"));
const fromFrame = (data: unknown, source: unknown) => act(async () => {
  window.dispatchEvent(new MessageEvent("message", { data, source: source as MessageEventSource }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});
const draw = async (frame: HTMLIFrameElement, height = 300) => {
  await fromFrame({ jsonrpc: "2.0", id: "init", method: "ui/initialize", params: {} }, frame.contentWindow);
  await fromFrame({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} }, frame.contentWindow);
  await fromFrame({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height } }, frame.contentWindow);
  await settle();
};
const show = async (message: Message) => {
  newestRev = message.app!.rev;
  await render(message);
  await draw(Array.from(card().querySelectorAll("iframe")).at(-1)!);
};
const pick = async (name: string) => {
  const trigger = overlay()!.querySelector<HTMLElement>("[data-page-version]")!;
  await act(async () => { trigger.focus(); trigger.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
  const option = Array.from(document.querySelectorAll<HTMLElement>("[role=option]")).find((one) => one.textContent?.startsWith(name))!;
  await act(async () => { option.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); option.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
  await settle();
};
const PICK = { jsonrpc: "2.0", method: POINTED_METHOD, params: { tag: "button", role: "button", text: "Choose Pro", selector: "main > section:nth-of-type(2) > button", html: "<button>Choose Pro</button>" } };

beforeEach(() => {
  newestRev = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (path) => {
    const url = new URL(path, "http://tako.test");
    const rev = url.searchParams.get("rev");
    return json(200, botHtmlDocument({ messageId: "a1", rev: rev === null ? newestRev : Number(rev), html: `<p>${rev === null ? "newest" : `version ${Number(rev) + 1}`}</p>` }));
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly report: (entries: Array<{ isIntersecting: boolean }>) => void) {}
    observe() { this.report([{ isIntersecting: true }]); }
    disconnect() {}
  });
  pool = createAppPool({ limit: 3 });
  localStorage.clear();
  __resetImageCacheForTests();
  forgetAnswers();
  forgetPointedChips();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a bot's page in the chat", () => {
  it("stands in the chat with Full screen as its only button, once it is drawn", async () => {
    await render(row(payload()));
    expect(inlineFrame().getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    expect(card().querySelectorAll("button")).toHaveLength(0);
    await draw(inlineFrame());
    expect(card().querySelector<HTMLElement>("[data-app-box]")!.style.height).toBe("300px");
    expect(Array.from(card().querySelectorAll("button"), (element) => element.getAttribute("aria-label"))).toEqual(["Full screen"]);
    expect(documents()[0]!.searchParams.get("origin")).toBe(window.location.origin);
  });

  it("changes in its place, and full screen steps back to the versions it keeps while the chat stays on the latest", async () => {
    await show(row(payload()));
    await show(row(payload({ doc: "d1", rev: 1, history: ["d0"] })));
    expect(host.querySelectorAll("[data-app]")).toHaveLength(1);
    expect(card().querySelector("[data-page-updated]")?.textContent).toBe("Updated");
    await click("Full screen", card());
    expect(overlay()!.textContent).toContain("From Pepper");
    expect(wideFrame().srcdoc).toContain("<p>newest</p>");
    await pick("Version 1");
    expect(documents().at(-1)!.searchParams.get("rev")).toBe("0");
    expect(Array.from(overlay()!.querySelectorAll("iframe")).at(-1)!.srcdoc).toContain("<p>version 1</p>");
    await click("Back to the latest", overlay()!);
    expect(overlay()!.querySelectorAll("iframe")).toHaveLength(1);
    await click("Close full screen", overlay()!);
    expect(inlineFrame().srcdoc).toContain("<p>newest</p>");
  });

  it("is as high as it was measured while it opens, and only as high as its line when it doesn't load", async () => {
    const place = () => card().querySelector<HTMLElement>("[data-app-box]")!.style.height;
    let refuse: (error: Error) => void = () => {};
    fetchMock.mockImplementation(() => new Promise((_resolve, reject) => { refuse = reject; }));
    await render(row(payload({ height: 900 })));
    expect(place()).toBe("900px");
    await act(async () => { refuse(new TypeError("Failed to fetch")); });
    await settle();
    expect(card().textContent).toContain("didn't load");
    expect(place()).toBe("");
  });

  it("has no list of versions while there is only one", async () => {
    await show(row(payload()));
    await click("Full screen", card());
    expect(overlay()!.querySelector("[data-page-version]")).toBeNull();
  });

  it("closes when the page passes on an Escape it had no use for, but not for another frame's", async () => {
    await show(row(payload()));
    await click("Full screen", card());
    await fromFrame({ jsonrpc: "2.0", method: ESCAPE_METHOD, params: {} }, window);
    expect(overlay()).not.toBeNull();
    await fromFrame({ jsonrpc: "2.0", method: ESCAPE_METHOD, params: {} }, wideFrame().contentWindow);
    expect(overlay()).toBeNull();
  });

  it("points in full screen: only the page's own frame, only while Point is on, and the pick becomes a chip and closes it", async () => {
    await show(row(payload()));
    await click("Full screen", card());
    expect(overlay()?.getAttribute("role")).toBe("dialog");
    expect(wideFrame().style.height).toBe("100%");
    const heard: unknown[] = [];
    wideFrame().contentWindow!.addEventListener("message", ({ data }) => { if (data?.method === "tako/point") heard.push(data.params); });
    await fromFrame(PICK, wideFrame().contentWindow);
    expect(chips()).toEqual([]);
    await click("Point", overlay()!);
    await settle();
    expect(heard.at(-1)).toEqual({ on: true });
    await fromFrame(PICK, window);
    expect(chips()).toEqual([]);
    await act(async () => { pressEscape(); });
    expect(overlay()).not.toBeNull();
    await settle();
    expect(heard.at(-1)).toEqual({ on: false });
    await click("Point", overlay()!);
    await fromFrame(PICK, wideFrame().contentWindow);
    expect(chips()).toEqual([{ appId: "a1", rev: 0, title: "Pricing", tag: "button", role: "button", text: "Choose Pro",
      selector: "main > section:nth-of-type(2) > button", html: "<button>Choose Pro</button>", number: 1 }]);
    expect(overlay()).toBeNull();
    await click("Full screen", card());
    await act(async () => { pressEscape(); });
    await settle();
    expect(overlay()).toBeNull();
    expect(inlineFrame()).toBeTruthy();
  });

  it("stops pointing in the page it leaves when another version opens", async () => {
    await show(row(payload()));
    await show(row(payload({ doc: "d1", rev: 1, history: ["d0"] })));
    await click("Full screen", card());
    const heard: unknown[] = [];
    wideFrame().contentWindow!.addEventListener("message", ({ data }) => { if (data?.method === "tako/point") heard.push(data.params.on); });
    await click("Point", overlay()!);
    await pick("Version 1");
    expect(heard).toEqual([true, false]);
  });

  it("keeps the drawn page in full screen until its change is drawn too, and closes when the change can't be kept", async () => {
    await show(row(payload()));
    const before = inlineFrame();
    newestRev = 1;
    await render(row(payload({ doc: "d1", rev: 1, history: ["d0"] })));
    await click("Full screen", card());
    expect(wideFrame()).toBe(before);
    await draw(inlineFrame());
    expect(overlay()!.querySelectorAll("iframe")).toHaveLength(1);
    expect(wideFrame()).not.toBe(before);
    await render(row(payload({ doc: "", rev: 2, history: ["d0", "d1"], blocked: "too-large" })));
    expect(overlay()).toBeNull();
    expect(card().textContent).toContain("can't be shown");
  });

  it("gives an MCP app none of a page's tools", async () => {
    await render(row(payload({ source: "mcp", mcp: { server: "excalidraw", tool: "create_view", resourceUri: "ui://excalidraw/app.html" } })));
    expect(card().querySelector("[data-page-tools]")).toBeNull();
  });
});

describe("pointed chips", () => {
  const chip = (selector: string) => ({ appId: "a1", rev: 0, title: "Pricing", tag: "div", role: "", text: selector, selector, html: "<div></div>" });

  const sent = () => takePointedChips("t1")!.pointed.map((part, index) => `${part.number ?? index + 1}${"selector" in part ? part.selector : ""}`);

  it("keep one chip per part, the newest few, and go with one send or come back when it fails, each with the number it had", () => {
    for (const selector of ["a", "b", "a"]) addPointedChip("t1", chip(selector));
    expect(takePointedChips("t2")).toBeNull();
    const taken = takePointedChips("t1")!;
    expect(taken.pointed).toMatchObject([{ selector: "a" }, { selector: "b" }]);
    expect(taken.pointed[0]).not.toHaveProperty("title");
    expect(takePointedChips("t1")).toBeNull();
    addPointedChip("t1", chip("c"));
    taken.restore();
    expect(sent()).toEqual(["1a", "2b", "3c"]);
    for (let n = 0; n < POINT_LIMITS.perMessage + 2; n += 1) addPointedChip("t1", chip(`s${n}`));
    expect(sent()).toEqual(["3s2", "4s3", "5s4", "6s5", "7s6"]);
  });
});
