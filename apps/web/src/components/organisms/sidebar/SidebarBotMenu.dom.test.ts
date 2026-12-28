// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot } from "@/state/store";
import { forgetOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { BotMenu, botMenu } from "./SidebarBotMenu";

const OWNER = { kind: "loopback" };
const CHAT_ONLY = { kind: "session", id: "s", label: "Staff laptop", scopes: ["client"], expiresAt: Date.now() + 60_000 };
let session: object;

const bot = (id: string, extra: Partial<Bot> = {}): Bot => ({
  id, threadId: `${id}-thread`, name: id, title: "", description: "", notifications: true, color: "green", unread: false,
  modelSelection: { instanceId: "fake", model: "m" }, messages: [], ...extra,
});
const unreadTasks = [{ threadId: "background", title: "Report", createdAt: 2, unread: true }, { threadId: "next", title: "Another report", createdAt: 3, unread: true }];

let root: Root;
let state: AppState;
let dispatched: Action[];
const asked = { onArchive: vi.fn(), onDelete: vi.fn(), onRename: vi.fn(), onNewSection: vi.fn(), onReplaceMain: vi.fn() };

const draw = () => root.render(createElement(BotEditorStore, {
  value: {
    state,
    dispatch: (action: Action) => { dispatched.push(action); state = reducer(state, action); draw(); },
    flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
  },
  children: createElement(BotMenu, asked),
}));
const openMenuOf = async (botId: string, change: Partial<AppState> = {}) => {
  state = { ...state, ...change };
  await act(async () => { draw(); await new Promise((resolve) => setTimeout(resolve, 0)); });
  await act(async () => { void botMenu.open({ payload: botId, anchor: { x: 50, y: 50 } }); });
};
const menuNamed = (name: string) => document.querySelector<HTMLElement>(`[role=menu][aria-label="${name}"]`);
const items = (within: ParentNode = document) => [...within.querySelectorAll<HTMLElement>("[role^=menuitem]")];
const words = (within: ParentNode = document) => items(within).map((item) => item.textContent);
const press = (name: string) => act(async () => { items().find((item) => item.textContent === name)!.click(); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", async (path: string) => Response.json(path === "/api/auth/session" ? session : path === "/api/devices" ? { devices: [] } : {}));
  setLocale("en");
  forgetAnswers();
  session = OWNER;
  forgetOwnerOrAdmin();
  dispatched = [];
  for (const spy of Object.values(asked)) spy.mockReset();
  state = { ...initialState, bots: [bot("atlas"), bot("bea")] };
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => { botMenu.close(); });
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("a bot's menu", () => {
  it("offers its actions in order under the bot's name, and renames", async () => {
    await openMenuOf("atlas");
    expect(words(menuNamed("Actions for atlas")!)).toEqual(["Pin", "Move to new section", "Mark as unread", "Rename bot", "Copy conversation ID", "Bot settings", "Archive", "Delete"]);
    await press("Rename bot");
    expect(asked.onRename).toHaveBeenCalledWith("atlas");
  });

  it("offers neither Archive nor Delete on the main bot, which the check-in and the other bots' reports need", async () => {
    await openMenuOf("atlas", { config: { ...initialState.config!, mainBotId: "atlas" } });
    expect(words()).toContain("Bot settings");
    expect(words().filter((word) => word === "Archive" || word === "Delete")).toEqual([]);
  });

  it("leaves out Archive, Delete and Move to new section for a device without the admin scope", async () => {
    session = CHAT_ONLY;
    await openMenuOf("atlas");
    expect(words()).toEqual(["Pin", "Mark as unread", "Rename bot", "Copy conversation ID", "Bot settings"]);
  });

  it("keeps only what works while the bot's device is offline", async () => {
    await openMenuOf("atlas", { bots: [bot("atlas", { device: { id: "desk", name: "desk" }, deviceOffline: true }), bot("bea")] });
    expect(items().filter((item) => item.getAttribute("aria-disabled") !== "true").map((item) => item.textContent)).toEqual(["Copy conversation ID", "Bot settings"]);
    expect(document.body.textContent).toContain("desk is offline");
  });
});

describe("moving a bot between sections", () => {
  it("moves it to a section, out to Unassigned, or into a new one", async () => {
    const work = { sections: ["Work", "Home"], bots: [bot("atlas"), bot("dodo", { section: "Work" })] };
    const choose = async (name: string) => {
      await openMenuOf("dodo", work);
      await press("Move to");
      await press(name);
    };
    await openMenuOf("dodo", work);
    await press("Move to");
    expect(items(menuNamed("Move to")!).map((item) => [item.textContent, item.getAttribute("aria-checked")])).toEqual([["Work", "true"], ["Home", "false"], ["Unassigned", "false"], ["Create section", null]]);
    await press("Home");
    await choose("Unassigned");
    expect(dispatched).toEqual([
      { type: "updateBot", botId: "dodo", patch: { section: "Home" } },
      { type: "updateBot", botId: "dodo", patch: { section: "" } },
    ]);
    await choose("Create section");
    expect(asked.onNewSection).toHaveBeenCalledWith("dodo");
  });

  it("offers a new section, with no list of sections, while there are none", async () => {
    await openMenuOf("atlas");
    expect(words()).not.toContain("Move to");
    await press("Move to new section");
    expect(asked.onNewSection).toHaveBeenCalledWith("atlas");
  });
});

it("marks everything read while anything is unread, and as unread once nothing is", async () => {
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    const { threadId } = JSON.parse(String(init?.body ?? "{}")) as { threadId?: string };
    const current = state.bots[0]!;
    return Response.json({ bot: { ...current, tasks: current.tasks!.map((task) => (task.threadId === threadId ? { ...task, unread: false } : task)) } });
  });
  await openMenuOf("atlas", { bots: [bot("atlas", { unread: true, tasks: unreadTasks })], selectedId: "another-bot" });
  expect(words()).not.toContain("Mark as unread");
  await press("Mark as read");
  await vi.waitFor(() => expect(state.bots[0]!.tasks!.every((task) => !task.unread)).toBe(true));
  await vi.waitFor(() => expect(botMenu.isOpen()).toBe(false));
  await openMenuOf("atlas");
  await press("Mark as unread");
  expect(state.bots[0]!.unread).toBe(true);
});
