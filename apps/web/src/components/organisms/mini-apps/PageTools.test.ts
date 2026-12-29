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
import { PAGE_HEIGHT } from "../../../../../../packages/shared/app-frame/page-height";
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

function Chips() {
  const chips = usePointedChips("t1");
  return createElement("output", { "data-chips": JSON.stringify(chips.map(({ id: _id, ...chip }) => chip)) });
}
const render = async (message: Message) => {
  await act(async () => {
    root.render(createElement(BotEditorStore, { value: store, children: [
      createElement(AppMessage, { key: "row", botId: "pepper", botName: "Pepper", threadId: "t1", message, pool }),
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
const PICK = { jsonrpc: "2.0", method: POINTED_METHOD, params: { tag: "button", role: "button", text: "Choose Pro", selector: "main > section:nth-of-type(2) > button", html: "<button>Choose Pro</button>" } };

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (path) => {
    const url = new URL(path, "http://tako.test");
    const rev = url.searchParams.get("rev");
    return json(200, botHtmlDocument({ messageId: "a1", rev: rev === null ? 0 : Number(rev), html: `<p>${rev === null ? "newest" : `version ${Number(rev) + 1}`}</p>` }));
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("IntersectionObserver", undefined);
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
  it("stands in the chat at the page height with Full screen as its only button", async () => {
    await render(row(payload()));
    expect(inlineFrame().getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    expect(card().querySelector<HTMLElement>("[data-app-box]")!.style.height).toBe(`${PAGE_HEIGHT.start}px`);
    expect(Array.from(card().querySelectorAll("button"), (element) => element.getAttribute("aria-label"))).toEqual(["Full screen"]);
    expect(documents()[0]!.searchParams.get("origin")).toBe(window.location.origin);
  });

  it("changes in its place, and full screen steps back to the versions it keeps while the chat stays on the latest", async () => {
    await render(row(payload()));
    await render(row(payload({ doc: "d1", rev: 1, history: ["d0"] })));
    expect(host.querySelectorAll("[data-app]")).toHaveLength(1);
    expect(card().querySelector("[data-page-updated]")?.textContent).toBe("Updated");
    await click("Full screen", card());
    expect(overlay()!.textContent).toContain("Page made by Pepper");
    expect(overlay()!.querySelector("[data-page-version]")?.textContent).toBe("V2");
    await click("Earlier version", overlay()!);
    await settle();
    expect(overlay()!.querySelector("[data-page-version]")?.textContent).toBe("V1 of 2");
    expect(documents().at(-1)!.searchParams.get("rev")).toBe("0");
    expect(wideFrame().srcdoc).toContain("<p>version 1</p>");
    expect(button("Earlier version", overlay()!).disabled).toBe(true);
    await click("Close full screen", overlay()!);
    expect(inlineFrame().srcdoc).toContain("<p>newest</p>");
    await click("Full screen", card());
    expect(overlay()!.querySelector("[data-page-version]")?.textContent).toBe("V2");
  });

  it("points in full screen: only the page's own frame, only while Point is on, and the pick becomes a chip and closes it", async () => {
    await render(row(payload()));
    await click("Full screen", card());
    expect(overlay()?.getAttribute("role")).toBe("dialog");
    expect(wideFrame().style.height).toBe("100%");
    const posted = vi.spyOn(wideFrame().contentWindow!, "postMessage").mockImplementation(() => {});
    await fromFrame(PICK, wideFrame().contentWindow);
    expect(chips()).toEqual([]);
    await click("Point", overlay()!);
    expect(posted).toHaveBeenLastCalledWith({ jsonrpc: "2.0", method: "tako/point", params: { on: true } }, "*");
    await fromFrame(PICK, window);
    expect(chips()).toEqual([]);
    await act(async () => { pressEscape(); });
    expect(overlay()).not.toBeNull();
    expect(posted).toHaveBeenLastCalledWith({ jsonrpc: "2.0", method: "tako/point", params: { on: false } }, "*");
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
