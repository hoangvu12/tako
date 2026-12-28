// @vitest-environment happy-dom
import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { takeToastBack, Toasts } from "@/components/molecules/Toasts";
import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { useEngineLimits } from "@/state/server-data/usage-limits";
import { BotEditorStore, initialState, StoreProvider, useStore, type Action, type AppState, type Bot, type InstanceInfo } from "@/state/store";
import { ConnectAppsHost } from "@/components/organisms/connect-apps/ConnectAppsHost";
import { closeConnectApps } from "@/components/organisms/connect-apps/open";
import { ModelPicker } from "@/components/organisms/model-picker/ModelPicker";
import { OnBotDevice } from "./OnBotDevice";
import { OfflineLine, OffWhileOffline } from "./OfflineDevice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const engine = (instanceId: string, displayName: string, model: string): InstanceInfo => ({
  instanceId, driverKind: "claudeAgent", displayName, access: "subscription",
  snapshot: { state: "available", version: "2.1.300", authenticated: true },
  models: { default: model, options: [{ id: model, label: model }] }, capabilities: { effortLevels: [], appsMcp: true },
});
const laptop = { id: "laptop-c", name: "laptop-c" };
const juniper: Bot = { id: "juniper", threadId: "thread", name: "Juniper", title: "", description: "", color: "green", device: laptop, deviceOffline: false,
  modelSelection: { instanceId: "there", model: "ledger-model" }, notifications: true, unread: false, messages: [] };

let root: Root | undefined;
let asked: string[], now: InstanceInfo[];
beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  asked = [];
  now = [engine("there", "Ledger AI", "ledger-model")];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    asked.push(`${init?.method ?? "GET"} ${String(input)}`);
    if (String(input) === "/api/instances?onDevice=laptop-c") return new Response(JSON.stringify({ instances: now }));
    if (String(input) === "/api/instances") return new Response(JSON.stringify({ instances: [engine("here", "Desk AI", "desk-model")] }));
    if (String(input) === "/api/computers?onDevice=laptop-c") return new Response('{"computers":[{"id":"0123456789ab","name":"Render box"}]}');
    if (String(input) === "/api/auth/session") return new Response('{"kind":"loopback"}');
    return new Response(String(input) === "/api/devices" ? '{"devices":[]}' : "{}");
  }));
});
afterEach(() => { act(() => root?.unmount()); root = undefined; vi.unstubAllGlobals(); delete window.takoDesktop; document.body.innerHTML = ""; });

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
async function show(of: Bot, children: ReactNode, state: Partial<AppState> = {}, beside?: ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const value = { state: { ...initialState, connected: true, instances: [engine("here", "Desk AI", "desk-model")], bots: [juniper], ...state },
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

  const asksOfFacts = () => asked.filter((one) => one === "GET /api/instances?onDevice=laptop-c" || one === "GET /api/config?onDevice=laptop-c");

  it("opened again, shows that device's AIs at once and asks nothing, until something there changed", async () => {
    const picker = () => createElement(ModelPicker, { bot: juniper, threadId: juniper.threadId });
    await show(juniper, picker());
    expect(asksOfFacts()).toHaveLength(2);
    act(() => root!.unmount());
    const host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    const value = { state: { ...initialState, connected: true, instances: [engine("here", "Desk AI", "desk-model")], bots: [juniper] },
      dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
    act(() => root!.render(createElement(BotEditorStore, { value, children: createElement(OnBotDevice, { of: juniper, children: picker() }) })));
    expect(host.textContent).toContain("ledger-model");
    await settle();
    expect(asksOfFacts()).toHaveLength(2);
    await act(async () => {
      publishLiveFrame({ kind: "list.changed", list: "settings" });
      await vi.waitFor(() => expect(asksOfFacts()).toHaveLength(4));
    });
  });

  const pip: Bot = { ...juniper, id: "pip", threadId: "pip-thread", name: "Pip", device: undefined, modelSelection: { instanceId: "here", model: "desk-model" } };
  const listAsks = () => asked.filter((one) => one === "GET /api/instances?onDevice=laptop-c");
  const chooseScope = async (scope: "bot" | "all") => {
    await act(async () => document.querySelector<HTMLElement>(`[data-picker-scope] [data-value="${scope}"]`)!.click());
    await settle();
  };
  const chooseAllBots = async (from = pip, beside?: ReactNode) => {
    const host = await show(from, [createElement(ModelPicker, { key: "picker", bot: from, threadId: from.threadId }), createElement(Fragment, { key: "beside" }, beside)], { bots: [pip, juniper] });
    await act(async () => host.querySelector<HTMLButtonElement>("[data-tour=model]")!.click());
    await settle();
    await chooseScope("all");
  };

  it("shows the AIs that picking a model for all bots just found there, and asks for them only once", async () => {
    await chooseAllBots();
    expect(listAsks()).toHaveLength(1);
    act(() => root!.unmount());
    const host = await show(juniper, createElement(ModelPicker, { bot: juniper, threadId: juniper.threadId }));
    expect(host.textContent).toContain("ledger-model");
    expect(listAsks()).toHaveLength(1);
  });

  it("picking a model for all bots uses the AIs that device's own screens just showed", async () => {
    await show(juniper, createElement(ModelPicker, { bot: juniper, threadId: juniper.threadId }));
    act(() => root!.unmount());
    await chooseAllBots();
    expect(listAsks()).toHaveLength(1);
  });

  it("asks this device for its AIs again once they changed, when a model for all bots is picked from a bot elsewhere", async () => {
    const asksHere = () => asked.filter((one) => one === "GET /api/instances").length;
    await chooseAllBots(juniper);
    expect(asksHere()).toBe(1);
    await chooseScope("bot");
    act(() => publishLiveFrame({ kind: "config" }));
    await chooseScope("all");
    expect(asksHere()).toBe(2);
  });

  it("switches the bots of a device whose settings changed while it was still being asked", async () => {
    const answering = globalThis.fetch, waiting: Array<() => void> = [];
    now = [engine("here", "Desk AI", "desk-model")];
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (input === "/api/instances?onDevice=laptop-c") await new Promise<void>((resolve) => waiting.push(resolve));
      return answering(input, init);
    });
    let dispatched!: ReturnType<typeof vi.fn>;
    const Listener = () => { dispatched = useStore().dispatch as unknown as ReturnType<typeof vi.fn>; return null; };
    await chooseAllBots(pip, createElement(Listener));
    await act(async () => document.querySelector<HTMLElement>("[data-picker-list] [data-menu-row]")!.click());
    act(() => publishLiveFrame({ kind: "list.changed", list: "settings" }));
    await act(async () => {
      await vi.waitFor(() => expect(waiting).toHaveLength(2));
      for (const answer of waiting) answer();
      await vi.waitFor(() => expect(dispatched.mock.calls.map(([action]) => action.botId)).toEqual(expect.arrayContaining(["pip", "juniper"])));
    });
  });

  it("keeps what the person just changed on that device when its screens are opened again", async () => {
    let change!: (action: Action) => void;
    const Changer = () => { change = useStore().dispatch; return null; };
    const Seen = () => useStore().state.instances.map(({ displayName }) => displayName).join();
    await show(juniper, [createElement(Changer, { key: "changer" }), createElement(Seen, { key: "seen" })]);
    now = [engine("there", "Ledger AI", "ledger-model"), engine("added", "Added AI", "added-model")];
    const askedBefore = asksOfFacts().length;
    act(() => change({ type: "instances", instances: now }));
    act(() => root!.unmount());
    const host = await show(juniper, createElement(Seen));
    expect(host.textContent).toBe("Ledger AI,Added AI");
    expect(asksOfFacts()).toHaveLength(askedBefore);
  });

  it("asks that device again on the next opening when its first answer never came", async () => {
    const Seen = () => useStore().state.instances.map(({ displayName }) => displayName).join();
    const answering = globalThis.fetch;
    vi.stubGlobal("fetch", async () => { throw new TypeError("no answer"); });
    await show(juniper, createElement(Seen));
    act(() => root!.unmount());
    vi.stubGlobal("fetch", answering);
    await show(juniper, createElement(Seen));
    expect(asksOfFacts()).toHaveLength(2);
  });

  it("offline, names the device, turns its settings off and leaves that device alone", async () => {
    const away = { ...juniper, deviceOffline: true };
    const host = await show(away, [createElement(OfflineLine, { key: "line", name: away.name }), createElement(OffWhileOffline, { key: "form", children: createElement("input") })]);
    expect(host.textContent).toContain("laptop-c is offline. You can change Juniper once it's back.");
    expect(host.querySelector("input")!.closest("fieldset")?.disabled).toBe(true);
    expect(asked.filter((ask) => ask.includes("onDevice"))).toEqual([]);
  });
});

describe("Connect apps from the settings of a bot on another device", () => {
  const listing = { id: "slack", label: "Slack", about: "Post updates", categories: ["communication"], ways: [{ kind: "sign-in", fields: [] }], actions: 2 };
  const account = (label: string, connectedAt: number) => ({ id: label.toLowerCase(), app: "slack", label, way: "sign-in", connectedAt });
  const answers: Record<string, unknown> = {
    "/api/connectors/apps": [listing],
    "/api/connectors/directory": { apps: [] },
    "/api/connectors/accounts": { accounts: [] },
    "/api/connectors/accounts?onDevice=laptop-c": { accounts: [account("Studio", 1), account("Shop", 2)] },
    "/api/connectors/account-choices?onDevice=laptop-c": { defaults: {}, bots: {} },
    "/api/home": { home: null, reachable: true, devices: [] },
    "/api/devices": { devices: [] },
    "/api/instances?onDevice=laptop-c": { instances: [engine("there", "Ledger AI", "ledger-model")] },
  };
  function Opener({ surface }: { surface: "apps" | "mcp" }) {
    const { dispatch } = useStore();
    return createElement("button", { onClick: () => dispatch({ type: "togglePlugins", open: true, surface }) }, "open");
  }
  async function openFrom(surface: "apps" | "mcp") {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
      asked.push(`${init?.method ?? "GET"} ${String(input)}`);
      return new Response(JSON.stringify(String(input) === "/api/auth/session" ? { kind: "loopback" } : answers[String(input)] ?? {}));
    }));
    const host = await show(juniper, createElement(Opener, { surface }), { bots: [juniper, { ...juniper, id: "atlas", name: "Atlas", device: undefined }] }, createElement(ConnectAppsHost));
    await act(async () => host.querySelector("button")!.click());
    await vi.waitFor(async () => { await settle(); expect(document.querySelector("[data-app-row], [data-own-servers-page]")).not.toBeNull(); }, 10_000);
    return document.querySelector<HTMLElement>("[role=dialog]")!;
  }
  afterEach(() => { act(() => closeConnectApps()); });

  it("shows the apps and bots of that device, and disconnects there", async () => {
    const page = await openFrom("apps");
    expect(page.querySelector("[data-app-row=slack]")?.textContent).toContain("2 accounts");
    await act(async () => page.querySelector<HTMLButtonElement>("[data-app-row=slack] button")!.click());
    await settle();
    expect([...page.querySelectorAll("[data-account-bot]")].map((row) => row.getAttribute("data-account-bot")), "the bots that use these accounts").toEqual(["juniper"]);
    const disconnect = () => page.querySelector<HTMLButtonElement>("[aria-label='Disconnect Studio from Slack']")!;
    await act(async () => disconnect().click());
    await act(async () => disconnect().click());
    await settle();
    expect(asked).toContain(`DELETE /api/connectors/accounts/studio?onDevice=laptop-c`);
  });

  it("opens the MCP servers of that device", async () => {
    const page = await openFrom("mcp");
    expect(page.querySelector("[data-own-servers-page]")).not.toBeNull();
    expect(asked.filter((ask) => ask.startsWith("GET /api/mcp/servers"))).toContain("GET /api/mcp/servers?onDevice=laptop-c");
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
  const hydrate = (bots: Bot[]) => act(async () => { seen.store!.dispatch({ type: "hydrate", bots, computerControl: {} }); });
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
    await act(async () => root!.render(createElement(StoreProvider, null, createElement(Picker), createElement(Toasts))));
    await act(async () => { seen.store!.dispatch({ type: "instances", instances: [shared] }); });
    await hydrate(bots);
    await settle();
    await act(async () => document.querySelector<HTMLButtonElement>("[data-tour=model]")!.click());
    await settle();
    await press("All bots");
    await press("new-model");
  }
  afterEach(async () => {
    act(() => takeToastBack("model"));
    await vi.waitFor(async () => { await settle(); expect(document.querySelector("[data-toast]")).toBeNull(); });
  });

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

it("stops showing a bot as working when its device goes offline mid-reply, and shows it again when the device is back", async () => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const seen: { store?: ReturnType<typeof useStore> } = {};
  function Probe() { seen.store = useStore(); return null; }
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(createElement(StoreProvider, null, createElement(Probe))));
  const working = { ...juniper, busy: true, tasks: [{ threadId: "thread", title: "Main", createdAt: 1, busy: true }] } as Bot;
  await act(async () => seen.store!.dispatch({ type: "hydrate", bots: [working], computerControl: {} }));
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
  await act(async () => seen.store!.dispatch({ type: "hydrate", bots: [away], computerControl: {} }));
  await act(async () => seen.store!.dispatch({ type: "select", id: away.id }));
  await act(async () => seen.store!.dispatch({ type: "botPatched", bot: away }));
  await settle();
  expect(reads).toEqual([]);
  await act(async () => seen.store!.dispatch({ type: "botPatched", bot: { ...away, deviceOffline: false } }));
  await settle();
  expect(reads).toHaveLength(1);
});
