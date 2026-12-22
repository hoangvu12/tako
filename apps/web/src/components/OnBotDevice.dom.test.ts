// @vitest-environment happy-dom
import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, StoreProvider, useStore, type AppState, type Bot, type Group, type InstanceInfo } from "@/state/store";
import { ModelPicker } from "./ModelPicker";
import { OnBotDevice } from "./OnBotDevice";
import { OfflineLine, OffWhileOffline } from "./OfflineDevice";
import { RoomWorkingFolder } from "./RoomWorkingFolder";
import { RoomComposer } from "./bot-access/RoomComposer";
import { ComputerLingerHost } from "./bot-panel/computer-linger";
import { ComputerTab } from "./bot-panel/ComputerTab";
import { useBotSettingsDerived } from "./bot-settings/useBotSettingsDerived";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const engine = (instanceId: string, displayName: string, model: string): InstanceInfo => ({
  instanceId, driverKind: "claudeAgent", displayName, access: "subscription",
  snapshot: { state: "available", version: "2.1.300", authenticated: true },
  models: { default: model, options: [{ id: model, label: model }] }, capabilities: { effortLevels: [] },
});
const laptop = { id: "laptop-c", name: "laptop-c" };
const juniper: Bot = { id: "juniper", threadId: "thread", name: "Juniper", title: "", description: "", color: "green", device: laptop, deviceOffline: false,
  modelSelection: { instanceId: "there", model: "ledger-model" }, notifications: true, unread: false, messages: [] };
const room: Group = { id: "desk", threadId: "desk-thread", name: "Desk", memberIds: [juniper.id], messages: [], defaultResponder: { kind: "mentions" },
  bulletin: "", unread: false, createdAt: 1, device: laptop, deviceOffline: false };

let root: Root | undefined;
let asked: string[];
beforeEach(() => {
  setLocale("en");
  asked = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    asked.push(`${init?.method ?? "GET"} ${String(input)}`);
    if (String(input) === "/api/instances?onDevice=laptop-c") return new Response(JSON.stringify({ instances: [engine("there", "Ledger AI", "ledger-model")] }));
    return new Response(String(input) === "/api/devices" ? '{"devices":[]}' : "{}");
  }));
});
afterEach(() => { act(() => root?.unmount()); root = undefined; vi.unstubAllGlobals(); delete window.duskDesktop; document.body.innerHTML = ""; });

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
async function show(of: Bot | Group, children: ReactNode, state: Partial<AppState> = {}, beside?: ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const value = { state: { ...initialState, connected: true, instances: [engine("here", "Desk AI", "desk-model")], bots: [juniper], groups: [room], ...state },
    dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root!.render(createElement(BotEditorStore, { value, children: [createElement(OnBotDevice, { key: "screens", of, children }), createElement(Fragment, { key: "beside" }, beside)] })));
  await settle();
  return host;
}

describe("the screens of a bot on another device", () => {
  it("shows the bot's model and lists the AIs of the bot's device, not this one's", async () => {
    const host = await show(juniper, createElement(ModelPicker, { bot: juniper, threadId: juniper.threadId }));
    expect(host.textContent).toContain("ledger-model");
    expect(host.textContent).not.toContain("Unavailable");
    await act(async () => host.querySelector<HTMLButtonElement>("[data-tour=model]")!.click());
    await settle();
    const menu = document.querySelector("[data-model-picker-content]")!;
    expect(menu.textContent).toContain("ledger-model");
    expect(menu.textContent).not.toContain("desk-model");
  });

  it("judges the bot's computer by its own device and names that device, also in the screen the app keeps connected", async () => {
    const onItsComputer: Bot = { ...juniper, computer: "local", browser: false };
    function Tab() { return createElement(ComputerTab, { bot: onItsComputer, derived: useBotSettingsDerived(onItsComputer) }); }
    const host = await show(onItsComputer, createElement(Tab), { bots: [onItsComputer] }, createElement(ComputerLingerHost));
    await vi.waitFor(async () => { await settle(); expect(host.textContent).toContain("This bot's AI can't use laptop-c."); });
    expect(host.textContent).toContain("Where Juniper works: laptop-c");
    expect(host.textContent).not.toMatch(/this computer/i);
  });

  it("lets a person type a folder there instead of offering this computer's folders", async () => {
    window.duskDesktop = { pickFolder: async () => "/this/computer" } as unknown as typeof window.duskDesktop;
    const host = await show(room, createElement(RoomWorkingFolder, { group: room }));
    expect(host.querySelector("input")).not.toBeNull();
    expect([...host.querySelectorAll("button")].map((button) => button.textContent?.trim())).not.toContain("Choose…");
  });

  it("offline, names the device, turns its settings off and leaves that device alone", async () => {
    const away = { ...juniper, deviceOffline: true };
    const host = await show(away, [createElement(OfflineLine, { key: "line", name: away.name }), createElement(OffWhileOffline, { key: "form", children: createElement("input") })]);
    expect(host.textContent).toContain("laptop-c is offline. You can change Juniper once it's back.");
    expect(host.querySelector("input")!.closest("fieldset")?.disabled).toBe(true);
    expect(asked.filter((ask) => ask.includes("onDevice"))).toEqual([]);
  });

  it("offline, a room says so where its composer was", async () => {
    const away = { ...room, deviceOffline: true };
    const host = await show(away, createElement(RoomComposer, { group: away, members: [juniper] } as unknown as Parameters<typeof RoomComposer>[0]), { groups: [away] });
    expect(host.querySelector("[role=status]")?.textContent).toBe("laptop-c is offline. You can write to Desk once it's back.");
    expect(host.querySelector("textarea")).toBeNull();
  });
});

it("stops showing a bot as working when its device goes offline mid-reply, and shows it again when the device is back", async () => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const seen: { store?: ReturnType<typeof useStore> } = {};
  function Probe() { seen.store = useStore(); return null; }
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(createElement(StoreProvider, null, createElement(Probe))));
  const working = { ...juniper, busy: true, tasks: [{ threadId: "thread", title: "Main", createdAt: 1, busy: true }] } as Bot;
  await act(async () => seen.store!.dispatch({ type: "hydrate", bots: [working], groups: [], computerControl: {} }));
  const busy = () => [seen.store!.state.bots[0]!.busy, seen.store!.state.bots[0]!.tasks![0]!.busy];
  expect(busy()).toEqual([true, true]);
  await act(async () => seen.store!.dispatch({ type: "botPatched", bot: { ...working, deviceOffline: true } }));
  expect(busy()).toEqual([false, false]);
  await act(async () => seen.store!.dispatch({ type: "botPatched", bot: { ...working, deviceOffline: false } }));
  expect(busy()).toEqual([true, true]);
});

it("leaves an offline device's chat unread without an error, and reads it once the device is back", async () => {
  const reads: string[] = [];
  vi.stubGlobal("fetch", (input: string) => { if (input.startsWith("/api/threads/thread/messages")) reads.push(input); return new Promise(() => {}); });
  const seen: { store?: ReturnType<typeof useStore> } = {};
  function Probe() { seen.store = useStore(); return null; }
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(createElement(StoreProvider, null, createElement(Probe))));
  const away = { ...juniper, deviceOffline: true, transcriptLoaded: false } as Bot;
  await act(async () => seen.store!.dispatch({ type: "hydrate", bots: [away], groups: [], computerControl: {} }));
  await act(async () => seen.store!.dispatch({ type: "select", id: away.id }));
  await act(async () => seen.store!.dispatch({ type: "botPatched", bot: away }));
  await settle();
  expect(reads).toEqual([]);
  await act(async () => seen.store!.dispatch({ type: "botPatched", bot: { ...away, deviceOffline: false } }));
  await settle();
  expect(reads).toHaveLength(1);
});
