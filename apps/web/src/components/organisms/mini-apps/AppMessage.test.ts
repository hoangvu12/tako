// @vitest-environment happy-dom
// happy-dom runs no script in the frame, so the View is played by message events from the frame's window.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { BotEditorStore, type Message, type useStore } from "@/state/store";
import type { AppDocument, AppPayload } from "../../../../../../packages/shared/app";
import { APP_SAMPLES, MCP_APP_SAMPLES } from "../../../../../../packages/shared/app-samples";
import { botHtmlDocument, mcpAppDocument } from "../../../../../../packages/shared/app-frame/document";
import { createAppPool, type AppPool } from "./app-pool";
import { __resetImageCacheForTests } from "@/lib/image-cache";
import { reloadPage } from "./page-reloads";
import { AppMessage } from "./AppMessage";
import { forgetAnswers } from "@/state/server-data/kept-answers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const counter = APP_SAMPLES.counter!;
const excalidraw = MCP_APP_SAMPLES.excalidraw!;

const htmlPayload = (more: Partial<AppPayload> = {}): AppPayload => ({
  v: 1, source: "html", title: counter.title, doc: "d0", rev: 0, bytes: 1234, height: 200,
  network: { connect: ["https://cdnjs.cloudflare.com"], resources: ["https://cdnjs.cloudflare.com", "https://fonts.googleapis.com"] },
  ...more,
});
const mcpPayload = (more: Partial<AppPayload> = {}): AppPayload => ({
  v: 1, source: "mcp", title: "Create view", doc: "x0", rev: 0, bytes: 432_000, border: true,
  network: { connect: ["https://esm.sh"], resources: ["https://esm.sh"], refused: ["http://localhost:8080", "https://example.com/path"] },
  mcp: { server: "excalidraw", serverTitle: "Excalidraw", tool: "create_view", resourceUri: excalidraw.resourceUri },
  ...more,
});
const row = (app: AppPayload | undefined, id = "a1"): Message => ({ id, role: "bot", kind: "app", at: 1, text: "[App] Coffee counter\nCups of coffee today", app });

const htmlDoc = (rev = 0, html = counter.html): AppDocument => botHtmlDocument({ messageId: "a1", rev, html });
const mcpDoc = (more: Partial<Parameters<typeof mcpAppDocument>[0]> = {}): AppDocument => mcpAppDocument({
  messageId: "a1", rev: 0, html: excalidraw.html, network: { connect: ["https://esm.sh"], resources: ["https://esm.sh"] },
  tool: excalidraw.tool, toolInput: excalidraw.toolInput, toolResult: excalidraw.toolResult,
  can: { serverTools: true, serverResources: true, message: true, openLinks: true, modelContext: true }, ...more,
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
const dispatch = vi.fn();
const flushBotPatches = vi.fn(async () => null);
const store = { state: {}, dispatch, flushBotPatches } as unknown as ReturnType<typeof useStore>;

let host: HTMLDivElement;
let root: Root;
let pool: AppPool;

const view = (message: Message) => createElement(BotEditorStore, {
  value: store,
  children: createElement(AppMessage, { botId: "pepper", maker: { botId: "pepper", name: "Pepper" }, threadId: "t1", message, pool }),
});
const mount = async (message: Message) => {
  await act(async () => { root.render(view(message)); });
  await settle();
};
const settle = () => act(async () => { for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
const find = <T extends Element = HTMLElement>(selector: string) => host.querySelector<T>(selector);
const button = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((element) => element.textContent?.trim() === label || element.getAttribute("aria-label") === label);
const frame = () => find<HTMLIFrameElement>("iframe")!;
const fromView = (data: unknown) => act(async () => {
  window.dispatchEvent(new MessageEvent("message", { data, source: frame().contentWindow as unknown as MessageEventSource }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});
let toView: any[] = [];
function listen() {
  toView = [];
  vi.spyOn(frame().contentWindow!, "postMessage").mockImplementation((message: unknown) => { toView.push(message); });
}
async function handshake() {
  listen();
  await fromView({ jsonrpc: "2.0", id: "init", method: "ui/initialize", params: {} });
  await fromView({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
}
async function engage() {
  await act(async () => {
    frame().dispatchEvent(new Event("pointerenter"));
    frame().focus();
    window.dispatchEvent(new Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
const posts = (match: string) => fetchMock.mock.calls.filter(([path, init]) => path.includes(match) && init?.method === "POST").map(([, init]) => JSON.parse(String(init!.body)));

beforeEach(() => {
  fetchMock.mockReset();
  dispatch.mockReset();
  flushBotPatches.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("takoDesktop", { openExternal: vi.fn(async () => true) });
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly report: (entries: Array<{ isIntersecting: boolean }>) => void) {}
    observe() { this.report([{ isIntersecting: true }]); }
    disconnect() {}
  });
  pool = createAppPool({ limit: 3 });
  localStorage.clear();
  __resetImageCacheForTests();
  forgetAnswers();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the row before its frame runs", () => {
  it("holds a page's place at its height, with its name and a button to open it", () => {
    const markup = renderToStaticMarkup(view(row(htmlPayload())));
    expect(markup).toContain('data-app="a1"');
    expect(markup).toContain("Coffee counter");
    expect(markup).toContain("height:200px");
    expect(markup).not.toContain("<iframe");
  });

  it("names an MCP app and its server above it, with info and Reload", () => {
    const markup = renderToStaticMarkup(view(row(mcpPayload())));
    for (const words of ["Create view", "App from Excalidraw", 'aria-label="About this app"', 'aria-label="Reload app"']) expect(markup).toContain(words);
  });

  it("reads as its text when there is no payload", () => {
    const markup = renderToStaticMarkup(view(row(undefined)));
    expect(markup).not.toContain("data-app=");
    expect(markup).toContain("Cups of coffee today");
  });

  it("shows its text and why when nothing could be stored", () => {
    const markup = renderToStaticMarkup(view(row(htmlPayload({ doc: "", blocked: "too-large" }))));
    expect(markup).toContain('data-app-state="unavailable"');
    expect(markup).toContain("Coffee counter can&#x27;t be shown");
    expect(markup).toContain("Cups of coffee today");
    expect(markup).not.toContain('aria-label="Reload app"');
  });
});

const draw = (height = 200) => fromView({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height } });

describe("a bot's page", () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async (path) => /\/app(\?|$)/.test(path) ? json(200, htmlDoc()) : json(202, { ok: true }));
  });

  it("mounts the document it fetched, verbatim, in the sandboxed frame", async () => {
    await mount(row(htmlPayload()));
    expect(fetchMock.mock.calls[0]![0]).toBe(`/api/threads/t1/messages/a1/app?origin=${encodeURIComponent(window.location.origin)}`);
    expect(find("[data-app]")!.getAttribute("data-app-state")).toBe("live");
    expect(frame().getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    expect(frame().hasAttribute("allow")).toBe(false);
    expect(frame().getAttribute("srcdoc")).toBe(htmlDoc().srcdoc);
    expect(pool.live()).toEqual(["t1:a1"]);
  });

  it("sends tako.send as the person's message from this app, only while they use it", async () => {
    await mount(row(htmlPayload()));
    await handshake();
    const ask = { jsonrpc: "2.0", id: "m1", method: "ui/message", params: { role: "user", content: [{ type: "text", text: "I have had 3 cups." }] } };
    await fromView(ask);
    expect(toView.find((message) => message.id === "m1")).toMatchObject({ error: { code: -32000 } });
    expect(posts("/messages")).toEqual([]);
    await engage();
    await fromView({ ...ask, id: "m2" });
    await settle();
    expect(flushBotPatches).toHaveBeenCalledWith("pepper");
    expect(posts("/api/bots/pepper/messages")).toEqual([{ threadId: "t1", sendId: expect.any(String), appMessage: { messageId: "a1", text: "I have had 3 cups." } }]);
    expect(toView.find((message) => message.id === "m2")).toEqual({ jsonrpc: "2.0", id: "m2", result: {} });
  });

  it("keeps what the page says it shows for the model, and follows its height", async () => {
    await mount(row(htmlPayload()));
    await handshake();
    await fromView({ jsonrpc: "2.0", id: "c1", method: "ui/update-model-context", params: { content: [{ type: "text", text: "3 cups" }] } });
    await settle();
    expect(posts("/apps/a1/context")).toEqual([{ threadId: "t1", content: [{ type: "text", text: "3 cups" }] }]);
    await fromView({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height: 333 } });
    expect(find<HTMLElement>("[data-app-box]")!.style.height).toBe("333px");
    expect(frame().style.height).toBe("333px");
  });

  it("starts at the height a check measured for this width", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(530);
    await mount(row(htmlPayload({ height: 700, phoneHeight: 980 })));
    expect(find<HTMLElement>("[data-app-box]")!.style.height).toBe("700px");
    act(() => root.unmount());
    root = createRoot(host);
    width.mockReturnValue(340);
    await mount(row(htmlPayload({ height: 700, phoneHeight: 980 })));
    expect(find<HTMLElement>("[data-app-box]")!.style.height).toBe("980px");
  });

  it("opens at the height it had the last time at this width, also when it is as tall as many screens", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(560);
    await mount(row(htmlPayload()));
    await handshake();
    await fromView({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height: 9_000 } });
    expect(frame().style.height).toBe("9000px");
    act(() => root.unmount());
    root = createRoot(host);
    act(() => { root.render(view(row(htmlPayload()))); });
    expect(find<HTMLElement>("[data-app-box]")!.style.height).toBe("9000px");
  });

  it("opens a link the person clicked through the desktop's browser", async () => {
    await mount(row(htmlPayload()));
    await handshake();
    await engage();
    await fromView({ jsonrpc: "2.0", id: "l1", method: "ui/open-link", params: { url: "https://example.com/a" } });
    expect((window as unknown as { takoDesktop: { openExternal: ReturnType<typeof vi.fn> } }).takoDesktop.openExternal).toHaveBeenCalledWith("https://example.com/a");
  });

  it("keeps the page on the screen until the changed one has drawn itself, at the same height", async () => {
    await mount(row(htmlPayload()));
    await handshake();
    await draw(260);
    const old = frame();
    fetchMock.mockImplementation(async (path) => /\/app(\?|$)/.test(path) ? json(200, htmlDoc(1, counter.html.replace("Cups of coffee today", "Cups today"))) : json(202, {}));
    await act(async () => { root.render(view(row(htmlPayload({ doc: "d1", rev: 1 })))); });
    await settle();
    const [kept, coming] = Array.from(host.querySelectorAll("iframe"));
    expect(kept).toBe(old);
    expect(coming!.srcdoc).toContain("Cups today");
    expect(find<HTMLElement>("[data-app-box]")!.style.height).toBe("260px");
    const say = (data: unknown) => act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data, source: coming!.contentWindow as unknown as MessageEventSource }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await say({ jsonrpc: "2.0", id: "init", method: "ui/initialize", params: {} });
    await say({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
    await say({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height: 300 } });
    await settle();
    expect(Array.from(host.querySelectorAll("iframe"))).toEqual([coming]);
    expect(find<HTMLElement>("[data-app-box]")!.style.height).toBe("300px");
  });

  it("shows its page at once when the chat is opened again minutes later, and asks nothing", async () => {
    await mount(row(htmlPayload()));
    act(() => root.unmount());
    root = createRoot(host);
    pool = createAppPool({ limit: 3 });
    const asked = fetchMock.mock.calls.length;
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 120_000 });
    await act(async () => { root.render(view(row(htmlPayload()))); });
    expect(frame().getAttribute("srcdoc")).toContain("Cups of coffee today");
    await settle();
    expect(fetchMock.mock.calls.slice(asked).map(([path]) => path)).toEqual([]);
  });

  it("starts its page over once on Reload, and keeps it when the server does not answer", async () => {
    await mount(row(htmlPayload()));
    await handshake();
    await draw();
    const before = frame();
    fetchMock.mockImplementation(async () => { throw new TypeError("Failed to fetch"); });
    await act(async () => reloadPage("a1"));
    const newest = () => Array.from(host.querySelectorAll("iframe")).at(-1)!;
    await vi.waitFor(async () => { await settle(); expect(newest()).not.toBe(before); });
    expect(newest().srcdoc).toContain("Cups of coffee today");
    expect(find("[data-app]")!.textContent).not.toContain("didn't load");
  });

  it("folds when the View asks to be closed, and opens again", async () => {
    await mount(row(htmlPayload()));
    await handshake();
    await fromView({ jsonrpc: "2.0", method: "ui/notifications/request-teardown", params: {} });
    const request = toView.find((message) => message.method === "ui/resource-teardown");
    await fromView({ jsonrpc: "2.0", id: request.id, result: {} });
    await settle();
    expect(find("[data-app]")!.getAttribute("data-app-state")).toBe("collapsed");
    expect(find("iframe")).toBeNull();
    expect(pool.live()).toEqual([]);
    await act(async () => button("Open")!.click());
    await settle();
    expect(find("[data-app]")!.getAttribute("data-app-state")).toBe("live");
  });

  it("says why when its page is not stored here", async () => {
    fetchMock.mockImplementation(async () => json(404, { error: "this app's page is not stored on this computer." }));
    await mount(row(htmlPayload()));
    expect(find("[data-app]")!.getAttribute("data-app-state")).toBe("unavailable");
    expect(find("[role=alert]")!.textContent).toBe("Coffee counter can't be shown");
    expect(find("[data-app]")!.textContent).toContain("Cups of coffee today");
    expect(find("[data-app]")!.textContent).not.toContain("[App]");
  });

  it("offers to try again when the server did not answer", async () => {
    fetchMock.mockImplementation(async () => { throw new TypeError("Failed to fetch"); });
    await mount(row(htmlPayload()));
    expect(find("[role=status]")!.textContent).toContain("Coffee counter didn't load");
    fetchMock.mockImplementation(async (path) => /\/app(\?|$)/.test(path) ? json(200, htmlDoc()) : json(202, {}));
    await act(async () => button("Try again")!.click());
    await settle();
    await handshake();
    await draw();
    expect(find("[data-app]")!.getAttribute("data-app-state")).toBe("live");
    expect(find("[data-app]")!.textContent).not.toContain("didn't load");
  });
});

describe("an MCP app", () => {
  it("lists what the frame may reach, its size, and what is always off", async () => {
    fetchMock.mockImplementation(async () => json(200, mcpDoc()));
    await mount(row(mcpPayload()));
    await act(async () => button("About this app")!.click());
    const info = find("[data-app-info]")!;
    expect(info.textContent).toContain("https://esm.sh");
    expect(info.textContent).toContain("Camera, microphone, location, clipboard, pop-ups and downloads");
    expect(button("About this app")!.getAttribute("aria-expanded")).toBe("true");
  });

  it("hands a write the bot's level declines straight back to the View, with no card of its own", async () => {
    fetchMock.mockImplementation(async (path) => /\/app(\?|$)/.test(path) ? json(200, mcpDoc())
      : json(403, { error: { code: -32000, message: "this bot asks before it changes anything, so its apps can only look." } }));
    await mount(row(mcpPayload()));
    await handshake();
    expect(toView.filter((message) => message.method === "ui/notifications/tool-input")).toHaveLength(1);
    expect(toView.find((message) => message.method === "ui/notifications/tool-result").params).toMatchObject(excalidraw.toolResult);
    await engage();
    await fromView({ jsonrpc: "2.0", id: "t1", method: "tools/call", params: { name: "export_to_excalidraw", arguments: {} } });
    await settle();
    expect(posts("/rpc")).toHaveLength(1);
    expect(posts("/rpc")[0]).not.toHaveProperty("confirmed");
    expect(toView.find((message) => message.id === "t1")).toMatchObject({ error: { code: -32000 } });
    expect(button("Allow")).toBeFalsy();
    expect(find("[data-app-strip]")).toBeNull();
  });

  it("says sign in again when its server signed the person out", async () => {
    fetchMock.mockImplementation(async (path) => /\/app(\?|$)/.test(path) ? json(200, mcpDoc())
      : json(401, { error: { code: -32000, message: "Sign in to Excalidraw again" }, signIn: { server: "excalidraw" } }));
    await mount(row(mcpPayload()));
    await handshake();
    await fromView({ jsonrpc: "2.0", id: "r1", method: "tools/list", params: {} });
    await settle();
    expect(toView.find((message) => message.id === "r1")).toEqual({ jsonrpc: "2.0", id: "r1", error: { code: -32000, message: "Sign-in needed" } });
    expect(find("[data-app-strip]")!.textContent).toContain("Sign in to Excalidraw again");
    await act(async () => button("Sign in")!.click());
    expect(dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "mcp" });
  });

  it("draws the document's own reason under a read-only frame", async () => {
    fetchMock.mockImplementation(async () => json(200, mcpDoc({
      can: { serverTools: false, serverResources: false, message: true, openLinks: true, modelContext: true },
      blocked: { reason: "server-removed", text: "Excalidraw is no longer connected" },
    })));
    await mount(row(mcpPayload()));
    expect(find("[data-app]")!.getAttribute("data-app-state")).toBe("live");
    expect(find("[data-app-strip]")!.textContent).toContain("Excalidraw is no longer connected");
  });
});
