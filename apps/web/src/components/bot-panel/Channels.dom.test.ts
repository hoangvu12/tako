// @vitest-environment happy-dom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { MessengerPlatform, MessengerStatus } from "../../../../../packages/shared/messengers";
import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, reducer, type AppState, type Bot } from "@/state/store";
import { SettingsModal } from "../SettingsModal";
import { ChannelsCard } from "./DetailsTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const bot = (id: string, name: string) => ({
  id, name, threadId: `t-${id}`, tasks: [{ threadId: `t-${id}`, title: name, createdAt: 1 }], title: "", description: "", soul: "", color: "orange",
  notifications: true, unread: false, messages: [], modelSelection: { instanceId: "claude", model: "m1" },
}) as unknown as Bot;
const nova = bot("nova", "Nova"), quill = bot("quill", "Quill");
const start: AppState = { ...initialState, connected: true, selectedId: "nova", bots: [nova, quill] };
const unconnected = (platform: MessengerPlatform): MessengerStatus => ({ platform, state: "not_connected", groups: [], waiting: [] });
const neither = [unconnected("telegram"), unconnected("discord")];
const owner = { id: "1", name: "Sam" };

let root: Root;
let platforms: MessengerStatus[] | "down";
beforeEach(() => {
  setLocale("en");
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => {
    const path = String(input).split("?")[0]!;
    if (path === "/api/session" || path === "/api/auth/session") return Response.json({ kind: "loopback", scopes: ["admin", "client"] });
    if (!path.endsWith("/messengers")) return Response.json({});
    return platforms === "down" ? Response.json({ error: "down" }, { status: 500 }) : Response.json({ platforms });
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

function Window({ of }: { of: Bot }) {
  const [state, dispatch] = useReducer(reducer, start);
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children: [createElement(ChannelsCard, { key: "card", bot: of }), state.appSettingsOpen && createElement(SettingsModal, { key: "settings" })] });
}
async function show(answer: typeof platforms, of = nova) {
  platforms = answer;
  await act(async () => root.render(createElement(Window, { of })));
  await act(() => vi.waitFor(() => expect(buttons().length).toBe(2)));
}
const settings = () => document.querySelector("[data-settings-sheet]");
const card = () => document.querySelector("section")!;
const buttons = () => [...card().querySelectorAll("button")].filter((button) => !button.disabled);
const rows = () => buttons().map((button) => `${button.parentElement!.textContent!.replace(button.textContent!, "").trim()} [${button.getAttribute("aria-label")}]`);

it("says each chat app's state and offers Connect or Manage", async () => {
  await show([
    { platform: "telegram", state: "online", handle: "@nova_helper_bot", owner, groups: [], waiting: [] },
    unconnected("discord"),
  ]);
  expect(rows()).toEqual(["Telegram@nova_helper_bot [Manage: Telegram]", "DiscordNot connected [Connect: Discord]"]);
});

it("says groups are waiting, and that an app is not working", async () => {
  await show([
    { platform: "telegram", state: "online", handle: "@nova_helper_bot", owner, groups: [], waiting: [{ id: "-1", name: "Book club", at: 1 }, { id: "-2", name: "Family", at: 2 }] },
    { platform: "discord", state: "error", handle: "nova", owner, groups: [], waiting: [], error: "Discord refused the key." },
  ]);
  expect(rows()).toEqual(["TelegramGroups waiting: 2 [Manage: Telegram]", "DiscordNot working [Manage: Discord]"]);
});

it("offers to read again when the states could not be read", async () => {
  await show("down", quill);
  expect(buttons().map((button) => button.getAttribute("aria-label"))).toEqual(["Try again: Telegram", "Try again: Discord"]);
  platforms = neither;
  await act(async () => buttons()[0]!.click());
  await act(() => vi.waitFor(() => expect(rows()).toEqual(["TelegramNot connected [Connect: Telegram]", "DiscordNot connected [Connect: Discord]"])));
  expect(settings()).toBeNull();
});

it("opens that app's own page from its row", async () => {
  await show(neither);
  await act(async () => buttons()[1]!.click());
  await act(() => vi.waitFor(() => expect(settings()?.textContent).toContain("Make a bot on Discord")));
  expect(settings()!.textContent).not.toContain("Make a bot on Telegram");
});
