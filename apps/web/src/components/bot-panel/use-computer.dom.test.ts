// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { noteDevices } from "@/lib/devices";
import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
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
  vi.unstubAllGlobals();
});

async function draw(computer?: string) {
  const bot = { id: "scout", threadId: "t", name: "Scout", title: "", description: "", color: "green", notifications: true, unread: false, messages: [], modelSelection: { instanceId: "test", model: "m" }, computer } as Bot;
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
