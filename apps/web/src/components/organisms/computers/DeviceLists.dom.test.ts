// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { publishLiveFrame, publishMissedFrames } from "@/lib/live-events";
import { OtherDeviceContext } from "@/lib/other-device";
import { resetSessionEnded } from "@/lib/session-ended";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type AppState, type Bot } from "@/state/store";
import type { ComputerUseView } from "../../../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../../../packages/shared/device-link";
import { NewBotDevice, NewDeviceThreadDialog, useNewDeviceThread } from "./DeviceMenu";
import { DevicePage, DevicesGroup } from "./DevicesSettings";
import { ComputersGroup } from "@/components/organisms/permissions/PermissionComputers";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const device = (id: string, name: string, more: Partial<WireDevice> = {}): WireDevice => ({ id, name, self: false, online: true, alwaysOn: false, platform: "linux", ...more });
const nova = { id: "nova", name: "Nova", color: "blue", modelSelection: { instanceId: "claude", model: "m" }, threadId: "nova-main", tasks: [], messages: [] } as unknown as Bot;

let root: Root, devices: WireDevice[], views: Record<string, ComputerUseView>, asked: string[], refused: boolean, held: Promise<void> | null;

function hold(): () => void {
  let release = () => {};
  held = new Promise((done) => { release = () => { held = null; done(); }; });
  return release;
}

function answer(method: string, path: string, body: any): object {
  if (path === "/api/devices" || path === "/api/bots/nova/devices") return { tailnet: true, devices };
  if (path === "/api/home") return { home: "studio", reachable: true, devices };
  const [, kind, id] = /^\/api\/([\w-]+)\/(\w+)$/.exec(path) ?? [];
  if (kind === "computer-use") return method === "PUT" ? views[id!] = { ...views[id!]!, ...body } : views[id!]!;
  if (kind === "devices") {
    devices = devices.map((one) => (one.id === id ? { ...one, ...body } : one));
    return devices.find((one) => one.id === id)!;
  }
  return {};
}

beforeEach(() => {
  setLocale("en");
  resetSessionEnded();
  forgetAnswers();
  [asked, refused, held] = [[], false, null];
  devices = [device("studio", "Studio", { self: true }), device("laptop", "Laptop")];
  views = { studio: { unavailable: null, may: "ask" }, laptop: { unavailable: null, may: "always" }, attic: { unavailable: null, may: "never" } };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET", path = String(input);
    asked.push(`${method} ${path}`);
    await held;
    return refused ? Response.json({ error: "Laptop didn't answer." }, { status: 503 }) : Response.json(answer(method, path, init?.body ? JSON.parse(String(init.body)) : {}));
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  flushSync(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function NewThreadWindow() {
  const start = useNewDeviceThread();
  return createElement("div", null, createElement("button", { onClick: () => start?.("nova") }, "New conversation on a device"), createElement(NewDeviceThreadDialog));
}

const show = (page: ReactNode, inside: { id: string; name: string; offline: boolean } | null = null) => {
  const value = { state: { ...initialState, bots: [nova] } as AppState, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(OtherDeviceContext, { value: inside }, page) })));
};
const close = () => flushSync(() => root.render(null));
const onScreen = () => document.body.textContent!;
const until = <Found>(find: () => Found | null | undefined | false): Promise<Found> =>
  vi.waitFor(() => find() || expect.fail(`never showed; on screen: ${onScreen()}`), { timeout: 2000, interval: 10 });
const settled = () => new Promise((done) => setTimeout(done, 120));
const says = (text: string) => until(() => onScreen().includes(text));
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (name: string) => { const found = await until(() => button(name)); flushSync(() => found.click()); };
const isOn = (name: string) => button(name)?.getAttribute("aria-checked") === "true";

const PLACES = {
  "which computers bots may use": { page: () => createElement(ComputersGroup), shows: "Always allow" },
  "the list of devices": { page: () => createElement(DevicesGroup), shows: "Laptop" },
  "one device": { page: () => createElement(DevicePage, { deviceId: "studio" }), shows: "Studio" },
  "the device of a new bot": { page: () => createElement(NewBotDevice, { device: undefined, disabled: false, onChange: () => {} }), shows: "Studio" },
} as const;
const places = Object.entries(PLACES);

it.each(places)("%s, opened a second time, shows at once and asks nothing", async (_, { page, shows }) => {
  show(page());
  await says(shows);
  await settled();
  const before = asked.length;
  close();
  show(page());
  expect(onScreen()).toContain(shows);
  await settled();
  expect(asked.slice(before)).toEqual([]);
});

it.each(places)("%s asks again after a device came or went while it was closed, with the old list up meanwhile", async (_, { page, shows }) => {
  show(page());
  await says(shows);
  close();
  await settled();
  const before = asked.length;
  publishLiveFrame({ kind: "list.changed", list: "devices" });
  await settled();
  expect(asked.slice(before), "nobody looks at it, so nothing is asked").toEqual([]);
  const release = hold();
  show(page());
  expect(onScreen()).toContain(shows);
  await until(() => asked.slice(before).includes("GET /api/devices"));
  release();
});

it("a computer that comes online shows by itself, with its choice", async () => {
  show(createElement(ComputersGroup));
  await says("Laptop");
  devices = [...devices, device("attic", "Attic")];
  publishLiveFrame({ kind: "list.changed", list: "devices" });
  await until(() => button("Attic")?.textContent === "Never allow");
});

it("a choice made elsewhere shows by itself", async () => {
  show(createElement(ComputersGroup));
  await until(() => button("Laptop")?.textContent === "Always allow");
  views.laptop = { unavailable: null, may: "never" };
  publishLiveFrame({ kind: "list.changed", list: "computer-permissions" });
  await until(() => button("Laptop")?.textContent === "Never allow");
});

it("a refresh that fails keeps the list and every choice, and says so where nothing moves", async () => {
  show(createElement(ComputersGroup));
  await until(() => button("Laptop"));
  const rows = document.querySelectorAll("[data-setting-row]").length;
  refused = true;
  publishMissedFrames();
  await until(() => button("Couldn't refresh. Try again"));
  expect([button("Studio")?.textContent, button("Laptop")?.textContent]).toEqual(["Ask every time", "Always allow"]);
  expect(document.querySelectorAll("[data-setting-row]")).toHaveLength(rows);
  refused = false;
  await until(() => { button("Couldn't refresh. Try again")?.click(); return !button("Couldn't refresh. Try again"); });
});

it("a list that never came says so and comes with Try again", async () => {
  refused = true;
  show(createElement(DevicesGroup));
  await says("Couldn't load this.");
  refused = false;
  await press("Try again");
  await says("Laptop");
});

it("Always on shows at once and goes back with the reason when the device refuses", async () => {
  show(createElement(DevicePage, { deviceId: "studio" }));
  await until(() => button("Always on"));
  const release = hold();
  await press("Always on");
  expect(isOn("Always on")).toBe(true);
  refused = true;
  release();
  await says("Couldn't save: Laptop didn't answer.");
  expect(isOn("Always on")).toBe(false);
});

it("the window for a new conversation keeps its device row in place while the devices load, and asks nothing the second time", async () => {
  show(createElement(NewThreadWindow));
  await until(() => asked.length);
  await settled();
  const release = hold();
  await press("New conversation on a device");
  expect(button("Runs on")).toMatchObject({ disabled: true, textContent: "Studio" });
  release();
  await until(() => button("Runs on")?.disabled === false);
  await press("Cancel");
  await until(() => !button("Runs on"));
  const before = asked.length;
  await press("New conversation on a device");
  expect(button("Runs on")).toMatchObject({ disabled: false, textContent: "Studio" });
  await settled();
  expect(asked.slice(before)).toEqual([]);
});

it("inside another device's chat the list still comes from the signed-in server, and is kept once", async () => {
  show(createElement(ComputersGroup), { id: "laptop", name: "Laptop", offline: false });
  await until(() => button("Laptop"));
  await press("Laptop");
  flushSync(() => [...document.querySelectorAll<HTMLElement>("[role=option]")].find((option) => option.textContent!.startsWith("Never allow"))!.click());
  await until(() => asked.includes("PUT /api/computer-use/laptop"));
  await settled();
  const before = asked.length;
  close();
  show(createElement(ComputersGroup));
  expect(button("Laptop")?.textContent).toBe("Never allow");
  await settled();
  expect(asked.slice(before)).toEqual([]);
  expect(asked.filter((one) => one.includes("onDevice"))).toEqual([]);
});
