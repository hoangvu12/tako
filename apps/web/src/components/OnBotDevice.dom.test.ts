// @vitest-environment happy-dom
import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { useEngineLimits } from "@/lib/limit-resets";
import { BotEditorStore, initialState, StoreProvider, useStore, type AppState, type Bot, type Group, type InstanceInfo } from "@/state/store";
import { ModelPicker } from "./ModelPicker";
import { OnBotDevice } from "./OnBotDevice";
import { OfflineLine, OffWhileOffline } from "./OfflineDevice";
import { RoomWorkingFolder } from "./RoomWorkingFolder";
import { RoomComposer } from "./bot-access/RoomComposer";
import { ComputerLingerHost } from "./bot-panel/computer-linger";
import { ComputerTab } from "./bot-panel/ComputerTab";
import { useBotApps } from "./bot-settings/useBotApps";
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

describe("a model for all bots", () => {
  const atlas: Bot = { ...juniper, id: "atlas", threadId: "atlas-thread", name: "Atlas", device: undefined, deviceOffline: undefined, modelSelection: { instanceId: "shared", model: "old-model" } };
  const away: Bot = { ...atlas, id: "moss", threadId: "moss-thread", name: "Moss", device: { id: "server-a", name: "server-a" }, deviceOffline: true };
  const near: Bot = { ...atlas, id: "juniper", threadId: "thread", name: "Juniper", device: laptop, deviceOffline: false };
  const shared = engine("shared", "Shared AI", "old-model");
  shared.models.options.push({ id: "new-model", label: "new-model" }, { id: "newer-model", label: "newer-model" });

  const seen: { store?: ReturnType<typeof useStore> } = {};
  const models = () => Object.fromEntries(seen.store!.state.bots.map((bot) => [bot.name, (bot.tasks?.find((task) => task.threadId === bot.threadId)?.modelSelection ?? bot.modelSelection).model]));
  const hydrate = (bots: Bot[]) => act(async () => { seen.store!.dispatch({ type: "hydrate", bots, groups: [], computerControl: {} }); });
  const row = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("[data-model-picker-content] button")].find((one) => one.textContent?.trim() === name);
  const press = async (name: string) => { await act(async () => row(name)!.click()); await settle(); };
  let laptopAnswers = () => {};
  let writes: string[];

  async function pickForAll(bots: Bot[], answers: Record<string, Response> = {}, { pickedFor = atlas, slow = "/api/instances?onDevice=laptop-c" } = {}) {
    writes = [];
    const laptopReads = new Promise<void>((resolve) => { laptopAnswers = resolve; });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
      const path = String(input);
      if (init?.method === "PATCH") writes.push(`${path} ${String(init.body)}`);
      if (path === "/api/auth/session") return new Response('{"kind":"loopback"}');
      if (path === "/api/devices") return new Response('{"devices":[]}');
      if (path === slow) await laptopReads;
      if (path in answers) return answers[path]!.clone();
      if (path.startsWith("/api/instances")) return new Response(JSON.stringify({ instances: [shared] }));
      if (init?.method === "PATCH") return new Response("{}");
      return path.startsWith("/api/bots") || path.startsWith("/api/boot") ? new Promise<Response>(() => {}) : new Response("{}");
    }));
    function Picker() {
      seen.store = useStore();
      const bot = seen.store.state.bots.find((one) => one.id === pickedFor.id);
      return bot ? createElement(OnBotDevice, { of: bot, children: createElement(ModelPicker, { bot, threadId: bot.threadId }) }) : null;
    }
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await act(async () => root!.render(createElement(StoreProvider, null, createElement(Picker))));
    await act(async () => { seen.store!.dispatch({ type: "instances", instances: [shared] }); });
    await hydrate(bots);
    await settle();
    await act(async () => document.querySelector<HTMLButtonElement>("[data-tour=model]")!.click());
    await settle();
    await press("All bots");
    await press("new-model");
  }

  it("changes the bots of every device that answers, each on its own device, and names the ones that kept theirs", async () => {
    await pickForAll([atlas, near, away]);
    laptopAnswers();
    await vi.waitFor(async () => { await settle(); expect(document.body.textContent).toContain("Kept their model"); });

    expect(document.body.textContent).toMatch(/2 bots now use .*new-model: Atlas, Juniper\./);
    expect(document.body.textContent).toMatch(/Kept their model, because their device is offline or doesn't have this one: Moss\./);
    expect(models()).toEqual({ Atlas: "new-model", Juniper: "new-model", Moss: "old-model" });
    expect(writes.filter((write) => write.startsWith("/api/config")).map((write) => write.split(" ")[0]).sort()).toEqual(["/api/config", "/api/config?onDevice=laptop-c"]);
    expect(writes.some((write) => write.includes("moss") || write.includes("server-a"))).toBe(false);
  });

  it("shows the pressed model as busy until a slow device answers, and turns the other choices off meanwhile", async () => {
    await pickForAll([atlas, near]);
    expect(row("new-model")!.getAttribute("aria-busy")).toBe("true");
    expect(row("newer-model")!.closest("fieldset:disabled")).not.toBeNull();
    expect(models()).toEqual({ Atlas: "old-model", Juniper: "old-model" });
    laptopAnswers();
    await vi.waitFor(async () => { await settle(); expect(models()).toEqual({ Atlas: "new-model", Juniper: "new-model" }); });
    await vi.waitFor(async () => { await settle(); expect(row("new-model")).toBeUndefined(); });
  });

  const server = { id: "server-b", name: "server-b" };
  it("asks the device a bot moved to, or was added on, while it waited", async () => {
    await pickForAll([atlas, near]);
    await hydrate([atlas, { ...near, device: server }, { ...near, id: "sage", threadId: "sage-thread", name: "Sage", device: server }]);
    laptopAnswers();
    await vi.waitFor(async () => { await settle(); expect(models()).toEqual({ Atlas: "new-model", Juniper: "new-model", Sage: "new-model" }); });
    await vi.waitFor(async () => { await settle(); expect(document.body.textContent).toMatch(/All 3 bots now use .*new-model/); });
    expect(document.body.textContent).not.toContain("Kept their model");
  });

  it("says only that a bot wasn't changed when its device didn't answer", async () => {
    await pickForAll([atlas, { ...near, device: server }], { "/api/instances?onDevice=server-b": new Response('{"error":"not now"}', { status: 503 }) });
    await vi.waitFor(async () => { await settle(); expect(document.body.textContent).toContain("Not changed: Juniper."); });
    expect(document.body.textContent).not.toContain("Kept their model");
    expect(models()).toEqual({ Atlas: "new-model", Juniper: "old-model" });
  });

  it("names a bot whose own save was refused, with the server's reason, and doesn't count it", async () => {
    await pickForAll([atlas, near], { "/api/bots/juniper/tasks/thread": new Response('{"error":"laptop-c is offline, so nothing was changed."}', { status: 503 }) });
    laptopAnswers();
    await vi.waitFor(async () => { await settle(); expect(document.body.textContent).toMatch(/Atlas now uses .*new-model\. Not changed: Juniper\. laptop-c is offline, so nothing was changed\./); });
    expect(document.body.textContent).not.toContain("All 2 bots");
  });

  it.each<[string, string[]]>([["settings are saved", []], ["settings are refused too", ["/api/config", "/api/config?onDevice=laptop-c"]]])("says no bot changed when each refuses with 409 and the %s", async (_what, settings) => {
    const no = () => new Response('{"error":"Still working on something."}', { status: 409 });
    await pickForAll([atlas, near], Object.fromEntries(["/api/bots/atlas/tasks/atlas-thread", "/api/bots/juniper/tasks/thread", ...settings].map((path) => [path, no()])));
    laptopAnswers();
    await vi.waitFor(async () => { await settle(); expect(document.body.textContent).toContain("Not changed: Atlas, Juniper. Still working on something."); });
    expect(document.body.textContent).not.toMatch(/now uses? |Every bot/);
    expect(document.body.textContent!.includes("New bots don't start on it.")).toBe(settings.length > 0);
  });

  it("carries on after the menu is closed with Escape, and still says what changed", async () => {
    await pickForAll([atlas, near]);
    await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    await vi.waitFor(async () => { await settle(); expect(row("new-model")).toBeUndefined(); });
    laptopAnswers();
    await vi.waitFor(async () => { await settle(); expect(document.body.textContent).toMatch(/2 bots|Every bot|All 2 bots/); });
    expect(models()).toEqual({ Atlas: "new-model", Juniper: "new-model" });
  });

  it("sends nothing once the bot it was opened from is deleted", async () => {
    await pickForAll([atlas, near]);
    await hydrate([near]);
    laptopAnswers();
    await settle();
    await settle();
    expect(writes).toEqual([]);
    expect(models()).toEqual({ Juniper: "old-model" });
  });

  it("sends nothing once the device of the bot it was opened from goes offline, even if it comes back before the answer, and says so", async () => {
    await pickForAll([near, atlas], {}, { pickedFor: near, slow: "/api/instances" });
    await hydrate([{ ...near, deviceOffline: true }, atlas]);
    await settle();
    await hydrate([near, atlas]);
    laptopAnswers();
    await settle();
    await settle();
    expect(writes).toEqual([]);
    expect(models()).toEqual({ Juniper: "old-model", Atlas: "old-model" });
  });
});

it("shows the usage limits of the bot's own device", async () => {
  function Limits() { return createElement("p", null, useEngineLimits().map((limit) => limit.name).join()); }
  const limit = (name: string) => new Response(JSON.stringify({ checkedAt: 1, engines: [{ engine: name, name, driver: "x", window: null, usedPercent: 10, resetsAt: null, blocked: false }] }));
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => (String(input).startsWith("/api/limit-resets") ? limit(String(input).includes("onDevice=laptop-c") ? "Ledger AI" : "Desk AI") : new Response('{"devices":[]}'))));
  const host = await show(juniper, createElement(Limits), {}, createElement(Limits));
  expect([...host.querySelectorAll("p")].map((line) => line.textContent)).toEqual(["Ledger AI", "Desk AI"]);
});

it("lists the apps connected on the bot's own device", async () => {
  function Apps() { return createElement("p", null, useBotApps(juniper).apps.map((app) => app.label).join()); }
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => new Response(JSON.stringify(String(input).startsWith("/api/connectors/connected")
    ? { services: { [String(input).includes("onDevice=laptop-c") ? "slack" : "gmail"]: { connected: true } } } : { devices: [] }))));
  const host = await show(juniper, createElement(Apps));
  expect(host.querySelector("p")!.textContent).toBe("Slack");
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
