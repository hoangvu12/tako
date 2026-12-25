// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { noteDevices } from "@/lib/devices";
import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, StoreProvider, useStore, type Bot } from "@/state/store";
import { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { SettingsPage } from "./SettingsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LAPTOP = "3f1f4c2e-8f6b-4a52-9d3e-1c2b3a4d5e6f", SERVER = "7a2f4c2e-8f6b-4a52-9d3e-1c2b3a4d5e6f", CONNECTED = "0a1b2c3d4e5f";
const devices = [
  { id: LAPTOP, name: "Work laptop", self: false, online: false, platform: "win32" },
  { id: SERVER, name: "Home server", self: false, online: true, platform: "linux" },
];

let root: Root, patches: unknown[];
beforeEach(() => {
  setLocale("en");
  patches = [];
  noteDevices({ tailnet: true, devices } as Parameters<typeof noteDevices>[0]);
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path.startsWith("/api/devices")) return Response.json({ tailnet: true, devices });
    if (path.startsWith("/api/computers")) return Response.json({ computers: [{ id: CONNECTED, name: "Build box" }] });
    return new Response(null, { status: 404 });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  noteDevices({ tailnet: true, devices: [] });
  initialState.bots = [];
  vi.unstubAllGlobals();
});

const scout: Bot = { id: "scout", threadId: "t", name: "Scout", title: "", description: "", color: "green", notifications: true, unread: false, messages: [], modelSelection: { instanceId: "test", model: "m" } };
async function draw(computer?: string) {
  const bot = { ...scout, computer };
  const value = { state: { ...initialState, bots: [bot] }, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const derived = { patch: (patch: unknown) => patches.push(patch) } as never;
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(SettingsPage, { bot, derived }) })));
}
const pill = () => document.querySelector<HTMLButtonElement>("[data-panel-row='use-computer'] button")!;
const choices = () => [...document.querySelectorAll<HTMLElement>("[role='option']")];
const open = () => act(async () => pill().click());

it("offers Off, All computers and each computer a bot can use, by name", async () => {
  await draw();
  expect(pill().textContent).toBe("All computers");
  await open();
  expect(choices().map((choice) => choice.textContent)).toEqual(["Off", "All computers", "Work laptop", "Build box"]);
});

it.each([
  ["Off", undefined, "off"],
  ["Work laptop", undefined, LAPTOP],
  ["Build box", "off", CONNECTED],
  ["All computers", LAPTOP, null],
])("saves %s", async (name, before, computer) => {
  await draw(before);
  await open();
  await act(async () => choices().find((choice) => choice.textContent === name)!.click());
  expect(patches).toEqual([{ computer }]);
});

it.each([
  ["a computer that is offline by its name", LAPTOP, "Work laptop"],
  ["one a bot can't use from here by its name", SERVER, "Home server"],
  ["one that is gone as removed", "99999999-8f6b-4a52-9d3e-1c2b3a4d5e6f", "Removed computer"],
])("shows the computer a bot is limited to: %s", async (_what, computer, shown) => {
  await draw(computer);
  expect(pill().textContent).toBe(shown);
});

const REFUSAL = "That computer was removed.";
function serverThatRefuses(stored: Bot, listed: object) {
  const others = fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path === "/api/bots/scout" && init?.method === "PATCH") return Response.json({ error: REFUSAL }, { status: 400 });
    if (path === "/api/bots/scout") return Response.json({ bot: stored });
    if (path.startsWith("/api/bots?")) return Response.json({ bots: [listed] });
    return others(input, init);
  });
}
function Panel() {
  const { state } = useStore(), bot = state.bots[0]!, derived = useBotSettingsDerived(bot);
  return createElement("div", null, createElement(SettingsPage, { bot, derived }), createElement("p", { role: "alert" }, state.error));
}
const onLaptop = { device: { id: LAPTOP, name: "Work laptop" }, deviceOffline: false };

it.each([
  ["All computers", "a bot on this device", {}, {}, "Build box"],
  ["Off", "a bot on this device", { computer: "off" }, {}, "All computers"],
  ["All computers", "a bot on another device", {}, onLaptop, "Build box"],
  ["Build box", "a bot on another device", { computer: CONNECTED }, onLaptop, "Off"],
])("goes back to %s, and says why, when the server refuses the change for %s", async (before, _where, setting, elsewhere, picked) => {
  const stored = { ...scout, ...setting };
  serverThatRefuses(stored, "device" in elsewhere ? { ...scout, ...elsewhere, fromIndex: true } : stored);
  initialState.bots = [{ ...stored, ...elsewhere }];
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Panel))));
  expect(pill().textContent).toBe(before);
  await open();
  await act(async () => choices().find((choice) => choice.textContent === picked)!.click());
  expect(pill().textContent).toBe(picked);
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(document.querySelector("[role=alert]")!.textContent).toBe(REFUSAL);
  }, 3_000);
  expect(pill().textContent).toBe(before);
});
