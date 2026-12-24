// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { api: vi.fn(), dispatch: vi.fn(), config: {} as Record<string, unknown> };
});
vi.mock("@/state/store", () => ({ api: fixture.api, useStore: () => ({ state: { config: fixture.config }, dispatch: fixture.dispatch }) }));
// sealing has its own tests (apps/web/src/lib/sealed-send.test.ts): here the patch the card asked to save is what the server gets
vi.mock("@/lib/sealed-send", () => ({ putConfig: (patch: unknown) => fixture.api("/api/config", { method: "PUT", body: JSON.stringify(patch) }) }));

import { XCard } from "./XCard";

const KEY = "treg_live_0123456789";

interface Server {
  own: boolean;
  check: { ok: boolean; check: "treg"; balanceUsd?: number; message?: string };
  calls: Array<[string, string, unknown]>;
}
let server: Server;
let host: HTMLDivElement;
let root: Root;

const settle = () => act(async () => { for (let turn = 0; turn < 8; turn += 1) await Promise.resolve(); });
const card = () => host.querySelector<HTMLElement>('[data-app-tile="x"]')!;
const text = () => card().textContent ?? "";
const button = (label: string) => [...host.querySelectorAll("button")].find((element) => element.getAttribute("aria-label") === label || (element.querySelector("span:not([aria-hidden])") ?? element).textContent === label);
const field = () => host.querySelector<HTMLInputElement>("[data-x-key-form] input");
const configStatus = () => ({ treg: { configured: server.own } });

function serve() {
  fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    server.calls.push([method, path, body]);
    if (path === "/api/config" && method === "PUT") { server.own = Boolean(body.treg.key); fixture.config = configStatus(); return configStatus(); }
    if (path === "/api/keys/test" && method === "POST") return server.check;
    throw new Error(`unexpected ${method} ${path}`);
  });
}

async function mount(state: Partial<Server>) {
  server = { own: false, check: { ok: true, check: "treg", balanceUsd: 4.25 }, calls: [], ...state };
  fixture.config = configStatus();
  serve();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(XCard)));
  await settle();
}

async function type(value: string) {
  const input = field()!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function submit() {
  await act(async () => { host.querySelector<HTMLFormElement>("[data-x-key-form]")!.requestSubmit(); });
  await settle();
}
async function click(label: string) {
  await act(async () => { button(label)!.click(); });
  await settle();
}

beforeEach(() => {
  setLocale("en");
  fixture.api.mockReset();
  fixture.dispatch.mockReset();
  (window as unknown as { duskDesktop?: unknown }).duskDesktop = undefined;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the X card in Apps", () => {
  it("asks for a treg key with a link to treg.to, saves it where keys go, tests it once and says it works", async () => {
    await mount({});
    expect(card().dataset.xState).toBe("none");
    expect(field()).not.toBeNull();
    expect(host.querySelector<HTMLAnchorElement>('a[href="https://treg.to"]')?.textContent).toContain("Get a key at treg.to");
    await type(KEY);
    await submit();
    expect(server.calls).toEqual([
      ["PUT", "/api/config", { treg: { key: KEY } }],
      ["POST", "/api/keys/test", { provider: "treg" }],
    ]);
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: { treg: { configured: true } } });
    await act(async () => root.render(createElement(XCard)));
    expect(card().dataset.xState).toBe("own");
    expect(text()).toContain("Using your treg key");
    expect(text()).toContain("Treg is working ✓ Balance: $4.25.");
    expect(field()).toBeNull();
  });

  it("saves a pasted key into the desktop's encrypted store when the app has one", async () => {
    const setCredential = vi.fn(async (_name: string, value: string) => { server.own = Boolean(value); return configStatus(); });
    (window as unknown as { duskDesktop: unknown }).duskDesktop = { setCredential };
    await mount({});
    await type(KEY);
    await submit();
    expect(setCredential).toHaveBeenCalledWith("tregApiKey", KEY);
    expect(server.calls.some(([method, path]) => method === "PUT" && path === "/api/config")).toBe(false);
  });

  it("refuses something that is not a key without saving it", async () => {
    await mount({});
    await type("my treg key");
    await submit();
    expect(text()).toContain("doesn't look like an API key");
    expect(server.calls).toEqual([]);
  });

  it("says the key is missing when nothing was pasted", async () => {
    await mount({});
    await submit();
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/^Fill in /);
    expect(server.calls).toEqual([]);
  });

  it("Test shows treg's plain reason", async () => {
    await mount({ own: true, check: { ok: false, check: "treg", message: "treg rejected this key. Copy it again from treg.to." } });
    expect(card().dataset.xState).toBe("own");
    await click("Test");
    expect(text()).toContain("treg rejected this key. Copy it again from treg.to.");
  });

  it("removing the only key leaves no X, and the card asks for a key again", async () => {
    await mount({ own: true });
    expect(text()).toContain("Calls are billed to your treg balance");
    await click("Remove key");
    expect(text()).toContain("Bots can't search X until you add a key again.");
    expect(server.calls).toEqual([]);
    await click("Remove key");
    expect(server.calls).toContainEqual(["PUT", "/api/config", { treg: { key: "" } }]);
    await act(async () => root.render(createElement(XCard)));
    expect(card().dataset.xState).toBe("none");
    expect(field()).not.toBeNull();
  });
});
