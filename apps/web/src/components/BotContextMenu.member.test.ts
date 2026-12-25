import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ admin: false as boolean | null }));
vi.mock("react", async (importOriginal) => ({ ...await importOriginal<typeof import("react")>(), useLayoutEffect: () => {} }));
vi.mock("react-dom", async (importOriginal) => ({ ...await importOriginal<typeof import("react-dom")>(), createPortal: (node: ReactNode) => node }));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({}) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, bots: [chief, scout] }, dispatch: vi.fn() }) };
});

const { BotContextMenu } = await import("./Sidebar");
const base = { threadId: "thread", title: "", description: "", notifications: true, color: "green", unread: false, messages: [], modelSelection: { instanceId: "test", model: "test" } } as const;
const scout = { ...base, id: "scout", name: "Scout", tasks: [{ threadId: "thread", title: "a" }, { threadId: "t2", title: "b" }] } as unknown as Bot;
const chief = { ...base, id: "luna", name: "Luna", chiefOfStaff: true } as unknown as Bot;

beforeEach(() => {
  fixture.admin = false;
  vi.stubGlobal("document", { body: {} });
  vi.stubGlobal("window", { innerWidth: 1_000, innerHeight: 800, addEventListener: () => {}, removeEventListener: () => {} });
});
afterEach(() => vi.unstubAllGlobals());

const render = (bot: Bot) => renderToStaticMarkup(createElement(BotContextMenu, {
  menu: { botId: bot.id, x: 10, y: 10 }, onClose: vi.fn(), onArchive: vi.fn(), onDelete: vi.fn(), onNewSection: vi.fn(),
}));

describe("a team bot's actions for a session without the admin scope", () => {
  it("leaves out Archive, Delete and Move to new section, which an admin has", () => {
    const refused = ["Archive", "Delete", "Move to new section"];
    const offered = () => refused.filter((label) => render(scout).includes(`>${label}</span>`));
    fixture.admin = true;
    expect(offered()).toEqual(refused);
    fixture.admin = false;
    expect(offered()).toEqual([]);
  });
});
