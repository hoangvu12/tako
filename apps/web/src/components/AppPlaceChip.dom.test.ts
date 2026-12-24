// @vitest-environment happy-dom
import { act, createElement, useMemo, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { APP_PLACES, BOT_SETTINGS_LABELS, SETTINGS_SPOTS, placeUrl, type PlaceId } from "../../../../packages/shared/app-places";
import { en, type LocaleKey } from "@/locales";
import { loadLocale, setLocale } from "@/lib/i18n";
import { StoreRefContext } from "@/state/store-ref-context";
import { BotEditorStore, initialState, reducer, type AppState, type Bot, type InstanceInfo } from "@/state/store";
import { ChatMarkdown } from "./ChatMarkdown";
import { SettingsModal } from "./SettingsModal";
import { ThreadRefsProvider } from "./ThreadRefs";
import { SettingsPage } from "./bot-panel/SettingsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const devices = [{ id: "d1", name: "Desk", online: true, alwaysOn: true, platform: "win32" }, { id: "d2", name: "Shelf", online: true, alwaysOn: false, platform: "linux" }];
const answers: Record<string, unknown> = {
  "/api/session": { kind: "loopback", scopes: ["admin", "client"] },
  "/api/auth/session": { authenticated: true, scopes: ["admin", "client"] },
  "/api/devices": { thisDevice: "d1", devices },
  "/api/home": { home: "d1", devices },
  "/api/home/plan": {},
  "/api/computers": { computers: [] },
  "/api/computers/vps": { configured: false, available: false, problem: null, instances: [] },
  "/api/logins": { logins: [{ id: "l1", site: "shop.example", hosts: [], exactHost: false, username: "sam", hasTotp: false, source: "settings", bots: "all", createdAt: 1 }], onePassword: { connected: false } },
  "/api/vault/contacts": { contacts: [] },
  "/api/secrets": { secrets: [] },
  "/api/app-skills": { skills: [{ id: "s1", name: "brief", description: "Writes a brief.", source: "test", addedAt: 1, warnings: [] }], shared: true },
  "/api/bots/nova/library": { facts: [], shared: [], review: [], imported: null, rolledBack: false },
  "/api/bots/nova/skills": { skills: [] },
  "/api/app-skills/import": { skills: [] },
  "/api/bot-defaults": { defaults: { profile: {} }, modelSelection: { instanceId: "claude", model: "m1" }, suggestedName: "" },
  "/api/mobile/devices": { devices: [], current: null },
  "/api/limit-resets": { checkedAt: 1, engines: [{ engine: "claude", name: "Claude", driver: "claudeAgent", window: "week", usedPercent: 20, resetsAt: null, blocked: false }] },
  "/api/usage/battery": { from: "2026-12-17", to: "2026-12-24", basis: "tokens", totalUsd: 0, totalTokens: 0, rows: [] },
  "/api/storage/bot-files": { folder: "/work", bots: [], measuring: false },
  "/api/workspace-backup": { busy: false },
  "/api/attachment-storage": { usedBytes: 1024, maxBytes: 1024 * 1024 },
  "/api/instances/hidden": { instances: [] },
  "/api/model-providers": { place: {}, catalog: { origin: "test", updatedAt: "2026-12-24", providers: 0, models: 0 }, providers: [], more: [] },
  "/api/usage/daily": { days: [], basis: "tokens", total: 0, totals: [], series: [] },
};
const claude = { instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", cliDefault: "claude", access: "subscription", snapshot: { state: "available", authenticated: true, installed: true }, models: { default: "m1", options: [{ id: "m1", label: "M1" }] } } as unknown as InstanceInfo;
const codexSignedOut = { ...claude, instanceId: "codex", driverKind: "codex", displayName: "Codex", snapshot: { state: "available", authenticated: false, installed: true } } as unknown as InstanceInfo;
const bot = (id: string, name: string, more: Partial<Bot> = {}) => ({
  id, name, threadId: `t-${id}`, tasks: [{ threadId: `t-${id}`, title: name, createdAt: 1 }], title: "", description: "", soul: "", color: "green", notifications: true, unread: false,
  messages: [], modelSelection: { instanceId: "claude", model: "m1" }, ...more,
}) as unknown as Bot;

let root: Root;
beforeEach(() => {
  setLocale("en");
  const shortcut = { available: true, enabled: false, key: "f8", keys: [{ id: "f8", label: "F8" }], taken: false };
  vi.stubGlobal("Notification", Object.assign(class {}, { permission: "granted" }));
  vi.stubGlobal("duskDesktop", {
    platform: "win32",
    talkShortcut: { state: async () => shortcut },
    point: { shortcut: async () => shortcut },
    routines: { wakeState: async () => ({ keepAwake: false, hold: false, reason: "off", at: null, onBattery: false }) },
    openAtLogin: { state: async () => ({ available: true, enabled: false }) },
    vaultCopy: { places: async () => ({ places: [{ key: "p1", kind: "server", label: "Shelf" }] }) },
    exportDiagnostics: async () => "",
  });
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => Response.json(answers[String(input).split("?")[0]!] ?? {})));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); setLocale("en"); document.documentElement.removeAttribute("data-mobile-app"); document.body.innerHTML = ""; });

const start: AppState = {
  ...initialState, connected: true, selectedId: "nova", instances: [claude, codexSignedOut],
  bots: [bot("nova", "Nova"), bot("scout", "Scout"), bot("old", "Old", { hidden: true })],
  config: { features: { browser: true }, spokenProgress: "short", browserEngine: { kind: "engine", offered: true } } as unknown as AppState["config"],
};
function Window({ text }: { text: string }) {
  const [state, dispatch] = useReducer(reducer, start);
  const storeRef = useMemo(() => ({ dispatch, state: () => start }), []);
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children: createElement(StoreRefContext, { value: storeRef }, createElement(ThreadRefsProvider, null,
    createElement(ChatMarkdown, { text, message: { threadId: "t-nova", messageId: "m1" } }),
    state.appSettingsOpen && createElement(SettingsModal))) });
}
const say = (text: string) => act(async () => root.render(createElement(Window, { text })));
const chip = () => document.querySelector<HTMLButtonElement>("button[data-place]");
const press = () => act(async () => chip()!.click());
const settings = () => document.querySelector("[data-settings-sheet]");
const marked = () => settings()?.querySelector("[data-spot]");

it.each(Object.keys(SETTINGS_SPOTS) as Array<keyof typeof SETTINGS_SPOTS>)("the button for %s opens Settings with that spot marked", async (id) => {
  await say(`Open [here](${placeUrl(id)}).`);
  await press();
  await act(() => vi.waitFor(() => expect(marked()?.textContent).toBe(en[SETTINGS_SPOTS[id].steps[0]]), { timeout: 3_000 }));
  const [, next] = SETTINGS_SPOTS[id].steps as readonly LocaleKey[];
  if (!next) return;
  await act(async () => marked()!.closest("button")!.click());
  expect(settings()!.textContent).toContain(en[next]);
});

it("names every row of a bot's settings as the bot's panel does", async () => {
  await act(async () => root.render(createElement(BotEditorStore, { value: { state: start, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }, children: createElement(SettingsPage, { bot: start.bots[0]!, derived: {} as never }) })));
  const rows = [...document.querySelectorAll("[data-panel-page] [data-row-title]")].map((row) => row.textContent);
  expect(rows.sort()).toEqual(Object.values(BOT_SETTINGS_LABELS).map((label) => en[label].replace("{name}", "Nova")).sort());
});

it.each(APP_PLACES.filter(({ target, steps }) => target.kind === "settings" && !steps.length))("the button for $id opens the page it names, with nothing marked", async ({ id, path }) => {
  await say(`Open [here](${placeUrl(id)}).`);
  await press();
  expect(settings()!.querySelector("section h2")!.textContent).toBe(en[path.at(-1)!]);
  expect(marked()).toBeNull();
});

it("is only words for a page this app's connection to another computer doesn't show", async () => {
  Object.assign(window.duskDesktop!, { remoteClient: { active: true } });
  await say("Open [x](duskbot://settings/add-login) or [y](duskbot://settings/theme).");
  expect(document.body.textContent).toContain("Open Settings › Vault or Settings › General.");
  expect([...document.querySelectorAll("button[data-place]")].map((one) => one.textContent)).toEqual(["Settings › General"]);
});

it("shows a place by the app's words for it in the person's language, not the bot's", async () => {
  await say("Open [somewhere](duskbot://settings/add-login).");
  expect(chip()!.textContent).toBe("Settings › Vault");
  await loadLocale("de");
  await say("Open [somewhere](duskbot://settings/add-login).");
  expect(chip()!.textContent).toMatch(/^Einstellungen › /);
});

it("opens the settings of the bot that wrote it, or of the bot its link names", async () => {
  await say("See [x](duskbot://settings/bot-permissions).");
  expect(chip()!.textContent).toBe("Nova › Advanced › Permissions");
  await say("See [x](duskbot://settings/bot-permissions?bot=scout).");
  expect(chip()!.textContent).toBe("Scout › Advanced › Permissions");
  await press();
  expect(settings()!.textContent).toContain("Permissions");
});

it("leaves the words of a link to a place the app doesn't have", async () => {
  await say("Open [Old page](duskbot://settings/gone).");
  expect(document.body.textContent).toContain("Open Old page.");
  expect(document.querySelector("a, button")).toBeNull();
});

it("is the path in words in the phone app, by the phone's own names where it has the place", async () => {
  document.documentElement.dataset.mobileApp = "ios";
  const words = async (id: PlaceId) => { await say(`[x](${placeUrl(id)})`); return document.body.textContent; };
  expect(await words("add-login")).toBe("You and settings › Vault › Add a login");
  expect(await words("add-computer")).toBe("Settings › Computer");
  expect(chip()).toBeNull();
});
