// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ admin: false as boolean | null }));
vi.mock("@/components/organisms/app-frame/DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({}) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { BotContextMenu } = await import("./Sidebar");
const { BotEditorStore, initialState } = await import("@/state/store");
const base = { threadId: "thread", title: "", description: "", notifications: true, color: "green", unread: false, messages: [], modelSelection: { instanceId: "test", model: "test" } } as const;
const scout = { ...base, id: "scout", name: "Scout", tasks: [{ threadId: "thread", title: "a" }, { threadId: "t2", title: "b" }] } as unknown as Bot;
const chief = { ...base, id: "luna", name: "Luna", chiefOfStaff: true } as unknown as Bot;

let root: Root;
beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function menuItems(bot: Bot, admin: boolean) {
  fixture.admin = admin;
  const value = { state: { ...initialState, bots: [chief, scout] }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const menu = { menu: { botId: bot.id, x: 10, y: 10 }, onClose: vi.fn(), onArchive: vi.fn(), onDelete: vi.fn(), onNewSection: vi.fn() };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(BotContextMenu, menu) })));
  return [...document.querySelectorAll('[data-bot-menu] [role="menuitem"]')].map((item) => item.textContent);
}

describe("a team bot's actions for a session without the admin scope", () => {
  it("leaves out Archive, Delete and Move to new section, which an admin has", async () => {
    const refused = ["Archive", "Delete", "Move to new section"];
    expect(await menuItems(scout, true)).toEqual(expect.arrayContaining(refused));
    const offered = await menuItems(scout, false);
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.filter((label) => refused.includes(label!))).toEqual([]);
  });
});
