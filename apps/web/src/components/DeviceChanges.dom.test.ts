// @vitest-environment happy-dom
import { act, createElement, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { useOwnConfigSaver } from "@/lib/config-saver";
import { setLocale } from "@/lib/i18n";
import type { Routine } from "@/lib/routines";
import { RoutinesSheet } from "@/mobile/sheets/RoutinesSheet";
import { BotEditorStore, initialState, StoreProvider, useStore, type Action, type AppState, type Bot, type Group, type Message } from "@/state/store";
import { configSecrets, sealKeySigningInput, type CardSealKey } from "../../../../packages/shared/saved-secrets";
import { CREDENTIAL_TARGETS, credentialSaveRequest, desktopCredentialSlot, type CredentialTargetId } from "../../../../packages/shared/credential-request";
import { ArchivedBotsPanel, botConfirmProps } from "./ArchivedBotsPanel";
import { useAskOnBotDevice } from "./AskConfirm";
import { BrowserProfilesManager } from "./BrowserProfilesManager";
import { ConfirmDialog } from "./ConfirmDialog";
import { FromOwner } from "./FromOwner";
import { GroupView } from "./GroupView";
import { ManageMembersPanel } from "./ManageMembersPanel";
import { OffWhileOffline } from "./OfflineDevice";
import { OnBotDevice } from "./OnBotDevice";
import { AvatarImageGenerator } from "./AvatarImageGenerator";
import { SecretRequestCard } from "./SecretRequestCard";
import { SignInRequestCard } from "./SignInRequestCard";
import { BotContextMenu } from "./SidebarBotMenu";
import { NewRoomPanel } from "./SidebarNewRoomPanel";
import { SidebarPopoverMenu } from "./SidebarPopoverMenu";
import { RoomContextMenu } from "./SidebarRoomMenu";
import { SidebarThreadRow } from "./SidebarThreadRow";
import { VoicePicker } from "./VoicePicker";
import { PanelHero } from "./bot-panel/PanelHero";
import { FolderPathDialog } from "./bot-panel/modals/FolderModal";
import { InboxAnswer } from "./inbox/InboxAnswer";
import type { InboxRow } from "../../../../packages/shared/inbox";
import { MacAccessCard } from "./bot-settings/MacAccessCard";
import { useBotApps } from "./bot-settings/useBotApps";
import { WebhookEditor } from "./WebhookTrigger";
import { BotRoutines } from "./routines/BotRoutines";
import { StoragePane } from "./storage/StoragePane";
import { SelectPill } from "./ui/SelectPill";
import { BatteryCard } from "./usage/BatteryCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const LAPTOP = { id: "laptop-c", name: "laptop-c" };
const SERVER = { id: "server-a", name: "server-a" };
const juniper: Bot = { id: "juniper", threadId: "thread", name: "Juniper", title: "", description: "", color: "green", device: LAPTOP, deviceOffline: false,
  modelSelection: { instanceId: "x", model: "x" }, notifications: true, unread: false, messages: [] };
const here = (id: string, name: string): Bot => ({ ...juniper, id, threadId: `${id}-thread`, name, device: undefined, deviceOffline: undefined });
const atlas = here("atlas", "Atlas"), sage = here("sage", "Sage"), moss = here("moss", "Moss");
const away = { ...juniper, deviceOffline: true };
const routine = { id: "r1", name: "Morning summary", prompt: "Summarize", target: "bot", botId: juniper.id, runOn: "maus", enabled: true, durationMinutes: 30, createdAt: 1, updatedAt: 1,
  schedule: { type: "daily", time: "09:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }, nextRunAt: Date.now() + 3_600_000 } as Routine;

let root: Root | undefined;
let answers: Record<string, unknown>;
let asked: string[];
let dispatched: Action[];
beforeEach(() => {
  setLocale("en");
  answers = { "GET /api/auth/session": { kind: "loopback" }, "GET /api/devices": { devices: [] }, "GET /api/instances": { instances: [] } };
  asked = [];
  dispatched = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const ask = `${init?.method ?? "GET"} ${String(input)}`;
    asked.push(ask);
    const answer = answers[ask] ?? answers[ask.split("?")[0]!];
    if (answer instanceof Response) return answer.clone();
    return answer === "down" ? new Response('{"error":"not now"}', { status: 503 }) : new Response(JSON.stringify(answer ?? {}));
  }));
});
afterEach(() => { act(() => root?.unmount()); root = undefined; vi.unstubAllGlobals(); delete window.duskDesktop; document.body.innerHTML = ""; });

const settle = (ms = 0) => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, ms)); });
async function show(screen: ReactNode, state: Partial<AppState> = {}) {
  root ??= createRoot(document.body.appendChild(document.createElement("div")));
  const value = { state: { ...initialState, connected: true, bots: [atlas, sage, moss, juniper], routinesLoadState: "ready" as const, ...state },
    dispatch: (action: Action) => { dispatched.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root!.render(createElement(BotEditorStore, { value, children: screen })));
  await settle();
}
const text = () => document.body.textContent ?? "";
const button = (name: string | RegExp) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => (typeof name === "string" ? one.textContent?.trim() === name || one.getAttribute("aria-label") === name : name.test(one.textContent ?? "")))!;
const usable = (one: Element) => !one.matches(":disabled") && !one.closest("fieldset:disabled");
const click = async (one: HTMLElement) => { await act(async () => { if (usable(one)) one.click(); }); await settle(); };
const press = (name: string | RegExp) => click(button(name));
async function type(field: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}

it("saves a shared browser profile, and reads its sign-ins, on the device of the bot it was opened from", async () => {
  answers["GET /api/config"] = { browserProfiles: [{ id: "work", name: "Work" }] };
  answers["PUT /api/config"] = answers["GET /api/config"];
  answers["GET /api/browser-sites"] = { running: false, sites: [] };
  await show(createElement(OnBotDevice, { of: juniper, children: createElement(BrowserProfilesManager, { bot: { ...juniper, browserProfile: "work" } }) }), { bots: [{ ...juniper, browserProfile: "work" }] });
  asked = [];
  await type(document.querySelector<HTMLInputElement>("form input")!, "Research");
  await press("Create profile");
  expect(asked.filter((ask) => ask.startsWith("PUT"))).toEqual(["PUT /api/config?onDevice=laptop-c"]);
  await act(async () => { for (const one of document.querySelectorAll("details")) { one.open = true; one.dispatchEvent(new Event("toggle")); } });
  await settle();
  const sites = asked.filter((ask) => ask.includes("/api/browser-sites"));
  expect(sites.length).toBeGreaterThan(0);
  for (const ask of sites) expect(ask).toContain("onDevice=laptop-c");
});

describe("settings saved from a bot's screen", () => {
  const inScreen = (children: ReactNode) => createElement(OnBotDevice, { of: juniper, children });
  const saves = () => asked.filter((ask) => /^(PUT|PATCH) |seal-key/.test(ask));

  it("a picture generator is chosen on the bot's device", async () => {
    answers["GET /api/config"] = answers["PUT /api/config"] = { imageGen: { provider: "openai", configured: true } };
    await show(inScreen(createElement(AvatarImageGenerator, { botLabel: "Juniper", disabled: false, generating: false, onGenerate: async () => {}, onSavingChange() {} })));
    const choice = document.querySelector("select")!;
    await act(async () => { choice.value = "xai"; choice.dispatchEvent(new Event("change", { bubbles: true })); });
    await settle();
    expect(saves()).toEqual(["PUT /api/config?onDevice=laptop-c"]);
  });

  it("the person's own voice is saved here, and the bot's device keeps the settings it had", async () => {
    answers["GET /api/config?onDevice=laptop-c"] = { imageGen: { provider: "xai" } };
    answers["PUT /api/config"] = { tts: { provider: "fish" }, imageGen: { provider: "openai" } };
    function Voice() {
      const { state, dispatch } = useStore();
      const { save } = useOwnConfigSaver(dispatch);
      return createElement("button", { onClick: () => void save({ tts: { provider: "fish" } }) }, state.config?.imageGen?.provider ?? "unread");
    }
    await show(inScreen(createElement(Voice)), { config: { tts: { provider: "openai" } } as AppState["config"] });
    await press("xai");
    expect(saves()).toEqual(["PUT /api/config"]);
    expect(text()).toBe("xai");
    expect(dispatched).toContainEqual(expect.objectContaining({ type: "configStatus", config: answers["PUT /api/config"] }));
  });
});

describe("what was open in a bot's screen when its device went offline", () => {
  const inScreen = (bot: Bot, children: ReactNode) => createElement(OnBotDevice, { of: bot, children: createElement(OffWhileOffline, null, children) });

  it("a dialog keeps what was typed, says why it can't save, and saves once the device is back", async () => {
    const onSave = vi.fn(async () => null), onClose = vi.fn();
    const dialog = createElement(FolderPathDialog, { title: "Working folder", initial: "/old", saving: false, error: null, onSave, onClose });
    await show(inScreen(juniper, dialog));
    const field = document.querySelector<HTMLInputElement>("input")!;
    await type(field, "/changed");
    field.focus();
    await show(inScreen(away, dialog));
    expect(document.activeElement?.getAttribute("role")).toBe("dialog");
    await press("Save");
    expect(onSave).not.toHaveBeenCalled();
    expect(usable(field)).toBe(false);
    expect(text()).toContain("laptop-c is offline");
    await press("Close");
    await press("Cancel");
    expect(onClose).toHaveBeenCalledTimes(2);

    await show(inScreen(juniper, dialog));
    await press("Save");
    expect(onSave).toHaveBeenCalledWith("/changed");
    expect(text()).not.toContain("laptop-c is offline");
  });

  it("a routine being edited can be left but not saved", async () => {
    const list = (bot: Bot) => inScreen(bot, createElement(BotRoutines, { bot }));
    answers["GET /api/routines"] = { routines: [routine], runs: [] };
    await show(list(juniper), { routines: [routine] });
    await click(document.querySelector<HTMLElement>("[aria-haspopup=dialog]")!);
    await press("Edit");
    expect(usable(button("Save"))).toBe(true);
    await show(list(away), { routines: [routine], bots: [atlas, away] });
    expect([...document.querySelectorAll("form input, form textarea"), button("Save"), button("Test")].some(usable)).toBe(false);
    await press("Cancel");
    expect(document.querySelector("form")).toBeNull();
  });

  it("a group's members can be left but not saved", async () => {
    const room = { id: "desk", threadId: "desk-thread", name: "Desk", memberIds: [juniper.id], messages: [], device: LAPTOP } as unknown as Group;
    const onClose = vi.fn();
    await show(inScreen(away, createElement(ManageMembersPanel, { group: room, onClose })), { bots: [away] });
    expect(usable(button("Save"))).toBe(false);
    await press("Cancel");
    expect(onClose).toHaveBeenCalled();
  });

  it("an automation's editor can be left but not saved", async () => {
    const onClose = vi.fn();
    await show(inScreen(away, createElement(WebhookEditor, { bots: [away], onClose, onCredential() {} })), { bots: [away] });
    expect(usable(document.querySelector("textarea")!)).toBe(false);
    expect(text()).toContain("laptop-c is offline");
    const ways = [...document.querySelectorAll<HTMLButtonElement>("button")].filter((one) => (one.getAttribute("aria-label") ?? one.textContent) === "Cancel");
    for (const way of ways) await click(way);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("a question can be left but not confirmed", async () => {
    const onConfirm = vi.fn(), onCancel = vi.fn();
    const question = createElement(ConfirmDialog, { open: true, tone: "neutral", title: "Delete it?", confirmLabel: "Delete", onConfirm, onCancel });
    await show(inScreen(juniper, question));
    await show(inScreen(away, question));
    expect(usable(document.activeElement!)).toBe(true);
    await press("Delete");
    expect(onConfirm).not.toHaveBeenCalled();
    await press("Cancel");
    expect(onCancel).toHaveBeenCalled();
  });

  it("deleting a shared browser profile can be called off but not confirmed", async () => {
    answers["GET /api/config"] = { browserProfiles: [{ id: "work", name: "Work" }, { id: "spare", name: "Spare" }] };
    const profiles = (bot: Bot) => createElement(OnBotDevice, { of: bot, children: createElement(OffWhileOffline, { children: createElement(BrowserProfilesManager, { bot }) }) });
    await show(profiles(juniper));
    await press("Delete Spare");
    await show(profiles(away), { bots: [away] });
    asked = [];
    const question = document.querySelector("[role=alertdialog]")!;
    const [cancel, confirm] = question.querySelectorAll("button");
    expect(question.textContent).toContain("laptop-c is offline");
    await click(confirm!);
    expect(asked.filter((ask) => ask.startsWith("PUT"))).toEqual([]);
    await click(cancel!);
    await vi.waitFor(async () => { await settle(50); expect(document.querySelector("[role=alertdialog]")).toBeNull(); });
    expect(asked.filter((ask) => ask.startsWith("PUT"))).toEqual([]);
  });

  it("a question is called off when the screen moves to another device's bot", async () => {
    const heard = vi.fn();
    function Asks() {
      const ask = useAskOnBotDevice();
      return createElement("button", { onClick: () => void ask({ title: "Start over?", confirmLabel: "Start over" }).then(heard) }, "Ask");
    }
    const screen = (of: Bot) => createElement(OnBotDevice, { of, children: createElement(Asks) });
    await show(screen(juniper));
    await press("Ask");
    expect(text()).toContain("Start over?");
    await show(screen({ ...juniper, id: "rowan", device: SERVER }));
    expect(heard.mock.calls).toEqual([[false]]);
    expect(text()).not.toContain("Start over?");
    await press("Ask");
    await press("Start over");
    expect(heard.mock.calls).toEqual([[false], [true]]);
  });

  it("deleting the bot from the list can't be confirmed", async () => {
    const remove = vi.fn();
    const question = (bots: Bot[]) => createElement(ConfirmDialog, { ...botConfirmProps({ kind: "delete", bot: juniper }, bots, { archive() {}, remove, archiveInstead() {} }), onCancel() {} });
    await show(question([atlas, away]));
    expect(text()).toContain("laptop-c is offline");
    const confirm = [...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].at(-1)!;
    await click(confirm);
    expect(remove).not.toHaveBeenCalled();
    await show(question([atlas, juniper]));
    await click(confirm);
    expect(remove).toHaveBeenCalledOnce();
  });

  it("a menu closes", async () => {
    const menu = createElement(SelectPill, { value: "a", label: "Voice", options: [{ value: "a", label: "First" }, { value: "b", label: "Second" }], onChange() {} } as unknown as Parameters<typeof SelectPill>[0]);
    await show(inScreen(juniper, menu));
    await click(document.querySelector<HTMLElement>("[aria-haspopup]")!);
    expect(document.querySelector("[role=listbox]")).not.toBeNull();
    await show(inScreen(away, menu));
    await vi.waitFor(async () => { await settle(50); expect(document.querySelector("[role=listbox]")).toBeNull(); });
  });

  const thread = { threadId: "thread", title: "Plans", createdAt: 1 };
  it.each<[string, () => ReactNode, string]>([
    ["a thread's menu", () => createElement(SidebarThreadRow, { task: thread, ownerId: juniper.id, current: true, now: "", locale: "en", onSelect() {}, onRename() {}, onDelete() {} } as unknown as Parameters<typeof SidebarThreadRow>[0]), "[data-thread-overlay]"],
    ["a … menu", () => createElement(SidebarPopoverMenu, { items: [{ key: "a", label: "Remove", onSelect() {} }], ariaLabel: "More", renderTrigger: () => "More" }), "[role=menu]"],
    ["a list of voices", () => createElement(VoicePicker, { value: "a", voices: [{ id: "a", label: "First" }, { id: "b", label: "Second" }], loading: false, query: "", onQuery() {}, onPick() {}, defaultLabel: "Default", ariaLabel: "Voice" }), "[role=listbox]"],
  ])("%s closes", async (_name, menu, opened) => {
    await show(inScreen(juniper, menu()));
    await click(document.querySelector<HTMLElement>("button[aria-expanded]")!);
    expect(document.querySelector(opened)).not.toBeNull();
    await show(inScreen(away, menu()));
    await vi.waitFor(async () => { await settle(50); expect(document.querySelector(opened)).toBeNull(); });
  });

  it("the avatar editor closes, and doesn't open until the device is back", async () => {
    function Hero({ bot }: { bot: Bot }) {
      const [open, setOpen] = useState(false);
      return createElement(PanelHero, { bot, patch() {}, editorOpen: open, onToggleEditor: () => setOpen((was) => !was) });
    }
    const editor = () => button("Edit bot avatar");
    await show(inScreen(juniper, createElement(Hero, { bot: juniper })));
    await click(editor());
    expect(editor().getAttribute("aria-expanded")).toBe("true");
    await show(inScreen(away, createElement(Hero, { bot: away })));
    expect(editor().getAttribute("aria-expanded")).toBe("false");
    await click(editor());
    expect(editor().getAttribute("aria-expanded")).toBe("false");
    await show(inScreen(juniper, createElement(Hero, { bot: juniper })));
    await click(editor());
    expect(editor().getAttribute("aria-expanded")).toBe("true");
  });

  it("a bot's sidebar menu says why, and keeps only what works without its device", async () => {
    const menu = createElement(BotContextMenu, { menu: { botId: juniper.id, x: 0, y: 0 } as Parameters<typeof BotContextMenu>[0]["menu"], onClose() {}, onArchive() {}, onDelete() {}, onRename() {} });
    const names = ["Pin", "Rename", "Delete", "Copy conversation ID", "Bot settings"];
    const works = () => names.filter((name) => { const one = [...document.querySelectorAll("[data-bot-menu] button")].find((item) => item.textContent?.trim().startsWith(name)); return one && usable(one); });
    await show(menu);
    expect(works()).toEqual(names);
    await show(menu, { bots: [atlas, away] });
    expect(works()).toEqual(["Copy conversation ID", "Bot settings"]);
    expect(text()).toContain("laptop-c is offline");
  });

  it("a bot's move can't be confirmed, even after its menu closed", async () => {
    answers["GET /api/devices"] = { devices: [{ ...SERVER, online: true, self: false }] };
    answers["POST /api/device-moves/juniper"] = new Response(JSON.stringify({ error: "x", confirm: "one", staysBehind: [{ kind: "webhook", names: ["Sales form"] }] }), { status: 409 });
    const menu = (open: boolean) => createElement(BotContextMenu, { menu: open ? { botId: juniper.id, x: 0, y: 0 } as Parameters<typeof BotContextMenu>[0]["menu"] : null, onClose() {}, onArchive() {}, onDelete() {} });
    await show(menu(true));
    await press("Move to device");
    await press("server-a");
    await show(menu(false));
    expect(usable(button("Move bot"))).toBe(true);
    await show(menu(false), { bots: [atlas, away] });
    expect(usable(button("Move bot"))).toBe(false);
    expect(text()).toContain("laptop-c is offline");
  });

  it("a group chat's sidebar menu says why, and still copies its ID", async () => {
    const room = { id: "desk", threadId: "desk-thread", name: "Desk", memberIds: [juniper.id], messages: [], device: LAPTOP } as unknown as Group;
    const menu = createElement(RoomContextMenu, { menu: { groupId: room.id, x: 0, y: 0 }, onClose() {}, onMoveToSection() {}, onDelete() {} });
    const works = () => [...document.querySelectorAll("[data-room-menu] button")].filter(usable).length;
    await show(menu, { groups: [room] });
    expect(works()).toBe(5);
    await show(menu, { groups: [{ ...room, deviceOffline: true }] });
    expect(works()).toBe(1);
    expect(usable(button("Copy conversation ID"))).toBe(true);
    expect(text()).toContain("laptop-c is offline");
  });

  it("a routine on the phone can't be run or copied", async () => {
    const sheet = createElement(RoutinesSheet, { sheet: { kind: "routines" }, open: true, onClose() {}, onOpenChat() {}, onOpenSheet() {} } as unknown as Parameters<typeof RoutinesSheet>[0]);
    await show(sheet, { routines: [routine] });
    await press(/Morning summary/);
    expect([button("Run now"), button("Duplicate")].map(usable)).toEqual([true, true]);
    await show(sheet, { routines: [routine], bots: [atlas, away] });
    expect([button("Run now"), button("Duplicate")].map(usable)).toEqual([false, false]);
  });
});

it("turns off cleaning up the chat folders of an offline device only", async () => {
  const chat = (title: string) => ({ chatId: title, title, lastUsedAt: 1, contents: { bytes: 4096, items: [], otherCount: 0, otherBytes: 0 } });
  answers["GET /api/storage/bot-files"] = { folder: "/here", measuring: false, bots: [
    { botId: juniper.id, name: "Juniper", device: LAPTOP, ownFolder: null, chats: [chat("Far chat")] }, { botId: atlas.id, name: "Atlas", device: { id: "desk-a", name: "desk-a" }, ownFolder: null, chats: [chat("Near chat")] }] };
  await show(createElement(StoragePane), { bots: [atlas, away] });
  await press(/Juniper/);
  expect(usable(button("Clean up Far chat"))).toBe(false);
  await press(/Atlas/);
  expect(usable(button("Clean up Near chat"))).toBe(true);
});

it("turns off the weekly cap of an offline device's bot only", async () => {
  const row = (bot: Bot) => ({ kind: "bot", id: bot.id, name: bot.name, usd: 0, tokens: 2500, share: 0.5 });
  answers["GET /api/usage/battery"] = { from: "", to: "", basis: "tokens", totalUsd: 0, totalTokens: 5000, rows: [row(juniper), row(atlas)] };
  await show(createElement(BatteryCard, { version: 1 }), { bots: [atlas, away] });
  const cap = async (name: RegExp, id: string) => { await press(name); return usable(document.querySelector(`[data-spend-cap="${id}"] button`)!); };
  expect(await cap(/Juniper/, juniper.id)).toBe(false);
  expect(await cap(/Atlas/, atlas.id)).toBe(true);
});

it("the first setup of a group on another device has no folder window of this computer", async () => {
  window.duskDesktop = { pickFolder: async () => "/this/computer" } as unknown as typeof window.duskDesktop;
  const room: Group = { id: "desk", threadId: "desk-thread", name: "Desk", memberIds: [juniper.id], messages: [], defaultResponder: { kind: "mentions" }, bulletin: "", unread: false, createdAt: 1, setupCompletedAt: null, setupSkippedAt: null };
  const names = () => [...document.querySelectorAll("button")].map((one) => one.textContent?.trim());
  await show(createElement(FromOwner, { group: room, children: createElement(GroupView, { group: room }) }), { groups: [room] });
  expect(names()).toContain("Choose");
  const there = { ...room, device: LAPTOP, deviceOffline: false };
  answers["GET /api/groups/desk"] = { group: there };
  await show(createElement(FromOwner, { group: there, children: createElement(GroupView, { group: there }) }), { groups: [there] });
  await vi.waitFor(async () => { await settle(); expect(text()).toContain("Set up"); });
  expect(names()).not.toContain("Choose");
});

describe("a bot that moves to another device while it is ticked", () => {
  const tick = async (name: string) => { await click(document.querySelector<HTMLElement>(`[data-bot-id="${name}"]`)!); };
  const gone = { ...sage, device: LAPTOP, deviceOffline: false };

  it("is not put in a new group", async () => {
    const panel = createElement(NewRoomPanel, { onClose() {} });
    await show(panel);
    await tick("atlas");
    await tick("sage");
    await show(panel, { bots: [atlas, gone, moss] });
    expect(usable(button("Create group chat"))).toBe(false);
    expect(text()).toContain("Pick at least two bots.");
    await tick("moss");
    await press("Create group chat");
    expect(dispatched).toEqual([expect.objectContaining({ type: "createGroup", memberIds: ["atlas", "moss"] })]);
  });

  it("is not added to a group, and members stay", async () => {
    const room = { id: "desk", threadId: "desk-thread", name: "Desk", memberIds: ["atlas"], messages: [] } as unknown as Group;
    const panel = createElement(ManageMembersPanel, { group: room, onClose() {} });
    await show(panel);
    await tick("sage");
    await tick("moss");
    await show(panel, { bots: [{ ...atlas, device: LAPTOP }, gone, moss] });
    await press("Save");
    expect(dispatched).toEqual([{ type: "patchGroup", groupId: "desk", patch: { memberIds: ["atlas", "moss"] } }]);
  });
});

it("lists only the apps of the device a bot moved to, also when that device's email can't be read", async () => {
  answers["GET /api/connectors/connected?onDevice=laptop-c"] = { services: { slack: { connected: true } } };
  answers["GET /api/email?onDevice=laptop-c"] = { state: "connected" };
  answers["GET /api/connectors/connected?onDevice=server-a"] = { services: {} };
  answers["GET /api/email?onDevice=server-a"] = "down";
  function Apps({ bot }: { bot: Bot }) { const { phase, apps } = useBotApps(bot); return createElement("p", null, `${phase}: ${apps.map((app) => app.label).join()}`); }
  await show(createElement(Apps, { bot: juniper }));
  expect(text()).toBe("ready: Email,Slack");
  await show(createElement(Apps, { bot: { ...juniper, device: SERVER } }));
  expect(text()).toBe("ready: ");
});

it.each<[string, () => ReactNode, string]>([
  ["the panel", () => createElement(BotRoutines, { bot: juniper }), "Routines are recurring tasks"],
  ["the phone", () => createElement(RoutinesSheet, { sheet: { kind: "routines", botId: juniper.id }, open: true, onClose() {}, onOpenChat() {}, onOpenSheet() {} } as unknown as Parameters<typeof RoutinesSheet>[0]), "No routines yet"],
])("%s says the list didn't load when the one-time sends can't be read, and tries again", async (_where, screen, empty) => {
  answers["GET /api/waits"] = "down";
  await show(screen());
  expect(text()).toContain("Couldn't load routines");
  expect(text()).not.toContain(empty);
  const at = Date.now() + 3_600_000;
  answers["GET /api/waits"] = { waits: [{ id: "w1", botId: juniper.id, label: "Friday report", at, until: at }] };
  answers["GET /api/routines"] = { routines: [], runs: [] };
  await press("Try again");
  expect(text()).toContain("Friday report");
  expect(text()).not.toContain("Couldn't load routines");
});

describe("a key a bot asks for in chat", () => {
  type Place = "here" | "laptop-c";
  const sealKeys = { here: signedSealKey("here"), "laptop-c": signedSealKey("laptop-c") };
  async function signedSealKey(keyId: Place): Promise<CardSealKey> {
    const curve = { namedCurve: "P-256" };
    const [signer, box] = await Promise.all([
      crypto.subtle.generateKey({ name: "ECDSA", ...curve }, true, ["sign", "verify"]),
      crypto.subtle.generateKey({ name: "ECDH", ...curve }, true, ["deriveBits"]),
    ]);
    const [who, to] = await Promise.all([crypto.subtle.exportKey("jwk", signer.publicKey), crypto.subtle.exportKey("jwk", box.publicKey)]);
    const identity = `${who.x}.${who.y}`, key = { version: 1 as const, keyId, x: to.x!, y: to.y! };
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signer.privateKey, sealKeySigningInput(key, identity));
    return { ...key, identity, signature: Buffer.from(signature).toString("base64url") };
  }
  const targets = Object.keys(CREDENTIAL_TARGETS) as CredentialTargetId[];
  let kept: Record<Place | "desktop", string[][]>;
  let provided: string[];
  let logins: string[];
  let refuses: Place | undefined;

  beforeEach(() => {
    kept = { here: [], "laptop-c": [], desktop: [] };
    provided = [];
    logins = [];
    refuses = undefined;
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input), "http://dusk.test");
      const place = (url.searchParams.get("onDevice") ?? "here") as Place;
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (url.pathname === "/api/seal-key") return new Response(JSON.stringify({ sealKey: await sealKeys[place] }));
      if (url.pathname.endsWith("/provided")) provided.push(url.pathname);
      if (url.pathname === "/api/config" && init?.method === "PUT" || url.pathname === "/api/logins/1password") {
        if (place === refuses) return new Response('{"error":"The settings file is locked"}', { status: 503 });
        kept[place].push([`sealed for ${body.sealed.keyId}`, url.pathname, ...(body.sealedPaths ?? [])]);
        return new Response('{"onePassword":{}}');
      }
      if (url.pathname.endsWith("/save-login") && init?.method === "POST") {
        const owner = url.pathname.includes(juniper.id) ? "laptop-c" : "here";
        logins.push(`${owner}: sealed for ${body.sealed.keyId}`);
        return body.sealed.keyId === owner ? new Response("{}") : new Response(JSON.stringify({ error: "Save again", sealKey: await sealKeys[owner] }), { status: 409 });
      }
      return new Response(url.pathname === "/api/auth/session" ? '{"kind":"loopback"}' : url.pathname === "/api/devices" ? '{"devices":[]}' : "{}");
    }));
  });

  async function answer(bot: Bot, target: CredentialTargetId) {
    const message = { id: `ask-${target}`, role: "bot", kind: "secret", at: 1, text: "", secret: { target, ...CREDENTIAL_TARGETS[target], requestKey: "k" } } as unknown as Message;
    await show(createElement(OnBotDevice, { key: `${bot.id}-${target}`, of: bot, children: createElement(SecretRequestCard, { botId: bot.id, threadId: bot.threadId, message }) }));
    await type(document.querySelector<HTMLInputElement>("input[type=password]")!, `fake-${target}`);
    await press("Save securely");
  }
  const withDesktop = () => {
    window.duskDesktop = { setCredential: async (slot: string, value: string) => { kept.desktop.push([slot, value]); return {}; } } as unknown as typeof window.duskDesktop;
  };
  const sent = (target: CredentialTargetId, place: Place) => {
    const { path, body } = credentialSaveRequest(target, `fake-${target}`);
    return [`sealed for ${place}`, path, ...configSecrets(body).keys()];
  };

  for (const target of targets) {
    for (const app of ["the desktop app", "a browser"]) {
      it(`${target} goes to the device of the bot that asked, from ${app}`, async () => {
        if (app === "the desktop app") withDesktop();
        await answer(juniper, target);
        await vi.waitFor(async () => { await settle(); expect(provided).toEqual([`/api/bots/juniper/secret-cards/ask-${target}/provided`]); });
        expect(kept).toEqual({ here: [], "laptop-c": [sent(target, "laptop-c")], desktop: [] });

        await answer(atlas, target);
        await vi.waitFor(async () => { await settle(); expect(provided).toHaveLength(2); });
        const slot = app === "the desktop app" ? desktopCredentialSlot(target) : null;
        expect(kept).toEqual({ here: slot ? [] : [sent(target, "here")], "laptop-c": [sent(target, "laptop-c")], desktop: slot ? [[slot, `fake-${target}`]] : [] });
      });
    }
  }

  it.each(["chat", "inbox"])("a login saved from a sign-in card in the %s is sealed for the bot's device at the first try, there and then here", async (place) => {
    const signIn = { site: "shop.test", url: "https://shop.test", place: "browser" };
    for (const bot of [juniper, atlas, juniper]) {
      const id = `sign-in-${bot.id}`;
      const row = { id, kind: "ask", tab: "needs-you", unread: true, at: 1, text: "", signIn, from: { name: bot.name, botId: bot.id }, origin: { botId: bot.id, threadId: bot.threadId, title: "", messageId: id } } as unknown as InboxRow;
      const message = { id, role: "bot", kind: "signin", at: 1, text: "", signIn } as unknown as Message;
      await show(place === "chat"
        ? createElement(OnBotDevice, { key: id, of: bot, children: createElement(SignInRequestCard, { botId: bot.id, botName: bot.name, threadId: bot.threadId, message }) })
        : createElement(InboxAnswer, { key: id, kind: "sign-in", view: { botId: null, threadId: null, rows: [row], anchor: null }, row, asker: bot }));
      await press("Save a login");
      await type(document.querySelector<HTMLInputElement>("input[name=password]")!, "fake-password");
      const before = logins.length;
      await press("Save and continue");
      await vi.waitFor(async () => { await settle(); expect(logins.length).toBeGreaterThan(before); });
      await settle(5);
    }
    expect(logins).toEqual(["laptop-c: sealed for laptop-c", "here: sealed for here", "laptop-c: sealed for laptop-c"]);
  });

  it("goes to that device from the inbox too", async () => {
    withDesktop();
    const secret = { target: "ttsKey", ...CREDENTIAL_TARGETS.ttsKey, requestKey: "k" };
    const row = { id: "ask-inbox", kind: "ask", tab: "needs-you", unread: true, at: 1, text: "", secret, from: { name: juniper.name, botId: juniper.id }, origin: { botId: juniper.id, threadId: juniper.threadId, title: "", messageId: "ask-inbox" } } as unknown as InboxRow;
    await show(createElement(InboxAnswer, { kind: "password", view: { botId: null, threadId: null, rows: [row], anchor: null }, row, asker: juniper }));
    await type(document.querySelector<HTMLInputElement>("input[type=password]")!, "fake-ttsKey");
    await press("Save securely");
    await vi.waitFor(async () => { await settle(); expect(provided).toHaveLength(1); });
    expect(kept).toEqual({ here: [], "laptop-c": [sent("ttsKey", "laptop-c")], desktop: [] });
  });

  it("isn't reported as provided when the bot's device refused it, and can be sent again", async () => {
    withDesktop();
    refuses = "laptop-c";
    await answer(juniper, "ttsKey");
    await vi.waitFor(async () => { await settle(); expect(document.querySelector("[role=alert]")).not.toBeNull(); });
    expect(provided).toEqual([]);
    refuses = undefined;
    await press("Save securely");
    await vi.waitFor(async () => { await settle(); expect(provided).toHaveLength(1); });
    expect(kept).toEqual({ here: [], "laptop-c": [sent("ttsKey", "laptop-c")], desktop: [] });
  });
});

describe("a question open in a bot's screen", () => {
  const spare = { browserProfiles: [{ id: "work", name: "Work" }, { id: "spare", name: "Spare" }] };
  const profiles = (bot: Bot) => createElement(OnBotDevice, { of: bot, children: createElement(BrowserProfilesManager, { bot }) });
  const changes: [string, Bot, ReactNode][] = [
    ["moves to another device", atlas, profiles({ ...atlas, device: LAPTOP })],
    ["moves here", juniper, profiles({ ...juniper, device: undefined })],
    ["moves between other devices", juniper, profiles({ ...juniper, device: SERVER })],
    ["is deleted and another one is shown", atlas, profiles(sage)],
    ["is deleted and nothing is shown", juniper, null],
    ["on this device is deleted and nothing is shown", atlas, null],
  ];
  it.each(changes)("closes and saves nothing when the bot %s", async (_, bot, after) => {
    answers["GET /api/config"] = spare;
    const state = { config: spare as AppState["config"] };
    await show(profiles(bot), state);
    await press("Delete Spare");
    const confirm = [...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].at(-1)!;
    await show(after, state);
    expect(document.querySelector("[role=alertdialog]")).toBeNull();
    await click(confirm);
    expect(asked.filter((ask) => ask.startsWith("PUT"))).toEqual([]);
  });

  it("still does what was confirmed for a bot on this device", async () => {
    answers["GET /api/config"] = answers["PUT /api/config"] = spare;
    await show(profiles(atlas), { config: spare as AppState["config"] });
    await press("Delete Spare");
    await click([...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].at(-1)!);
    expect(asked.filter((ask) => ask.startsWith("PUT"))).toEqual(["PUT /api/config"]);
  });
});

describe("the Mac access card", () => {
  const card = (bot: Bot) => createElement(OnBotDevice, { of: bot, children: createElement(MacAccessCard, { bot, patch() {} }) });
  beforeEach(() => { answers["GET /api/mac?onDevice=laptop-c"] = { available: true, enabled: true, online: true, name: "First Mac" }; });

  it("forgets the Mac of the device the bot left, and says when the new device's can't be loaded", async () => {
    answers["GET /api/mac?onDevice=server-a"] = "down";
    await show(card(juniper));
    expect(text()).toContain("First Mac");
    await show(card({ ...juniper, device: SERVER }));
    expect(text()).not.toContain("First Mac");
    expect(text()).toContain("Couldn't load whether the Mac can be used.");
    expect(document.querySelector("[role=switch]")).toBeNull();
  });

  it("stays away on a device without a Mac", async () => {
    answers["GET /api/mac?onDevice=laptop-c"] = { available: false };
    await show(card(juniper));
    expect(text()).toBe("");
  });
});

describe("deleting all archived bots", () => {
  const seen: { store?: ReturnType<typeof useStore> } = {};
  const onDone = vi.fn();
  let deletes: string[];
  const refused = { ...here("fern", "Fern"), hidden: true };
  const archived = [{ ...atlas, hidden: true }, { ...juniper, hidden: true }, refused, { ...here("rowan", "Rowan"), hidden: true, device: SERVER, deviceOffline: true }];

  async function open(bots: Bot[]) {
    deletes = [];
    onDone.mockClear();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
      const path = String(input);
      if (init?.method === "DELETE") {
        deletes.push(path);
        return path.includes(refused.id) ? new Response('{"error":"Fern is still working"}', { status: 409 }) : new Response("{}");
      }
      if (path === "/api/auth/session") return new Response('{"kind":"loopback"}');
      if (path === "/api/devices") return new Response('{"devices":[]}');
      return path.startsWith("/api/bots") || path.startsWith("/api/boot") ? new Promise<Response>(() => {}) : new Response("{}");
    }));
    function Panel() {
      seen.store = useStore();
      return createElement(ArchivedBotsPanel, { bots: seen.store.state.bots, onClose() {}, onDone });
    }
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await act(async () => root!.render(createElement(StoreProvider, null, createElement(Panel))));
    await hydrate(bots);
    await press("Delete all");
  }
  const hydrate = async (bots: Bot[]) => { await act(async () => { seen.store!.dispatch({ type: "hydrate", bots, groups: [], computerControl: {} }); }); await settle(); };
  const question = () => document.querySelector("[role=alertdialog]")!;
  const confirm = () => click([...question().querySelectorAll("button")].at(-1)!);

  it("names what goes and what stays before the click, deletes only the first, and reports from the answers", async () => {
    await open(archived);
    expect(question().textContent).toContain("Delete 3 of 4 archived bots?");
    expect(question().textContent).toContain("To be deleted: Atlas, Juniper, and Fern.");
    expect(question().textContent).toContain("Not deleted, because server-a is offline: Rowan.");
    await confirm();
    expect(deletes.map((path) => path.split("?")[0])).toEqual(["/api/bots/atlas", "/api/bots/juniper", "/api/bots/fern"]);
    await vi.waitFor(async () => { await settle(); expect(text()).toContain("Not deleted: Fern. Fern is still working"); });
    expect(onDone.mock.calls).toEqual([["Deleted: Atlas and Juniper."]]);
    expect(seen.store!.state.bots.map((bot) => bot.name)).toEqual(["Fern", "Rowan"]);
  });

  it("leaves out a bot whose device goes offline while the question is open", async () => {
    await open([archived[0]!, archived[1]!]);
    expect(question().textContent).toContain("Delete all archived bots?");
    await hydrate([archived[0]!, { ...away, hidden: true }]);
    expect(question().textContent).toContain("Not deleted, because laptop-c is offline: Juniper.");
    await confirm();
    expect(deletes.map((path) => path.split("?")[0])).toEqual(["/api/bots/atlas"]);
  });

  it("can't be confirmed when every device is offline", async () => {
    await open([{ ...away, hidden: true }]);
    expect(question().textContent).toContain("laptop-c is offline");
    expect(usable([...question().querySelectorAll("button")].at(-1)!)).toBe(false);
    await confirm();
    expect(deletes).toEqual([]);
  });
});
