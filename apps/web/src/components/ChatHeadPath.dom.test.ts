// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot, Task } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), state: undefined as unknown as AppState, phone: false }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  fixture.state = original.initialState;
  return { ...original, useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) };
});
vi.mock("@/lib/use-media-query", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/use-media-query")>(),
  usePhoneLayout: () => fixture.phone,
}));

const { ChatHeadPill } = await import("./ChatHeadPill");

const FIRST_MESSAGE = "create a section called Frost, i want you to ha";
const task = (threadId: string, title: string, parent?: [string, string], extra: Partial<Task> = {}): Task =>
  ({ threadId, title, createdAt: 1, updatedAt: 1, ...(parent ? { parent: { botId: parent[0], threadId: parent[1] } } : {}), ...extra });
const bot = (id: string, name: string, tasks: Task[]): Bot => ({
  id, name, threadId: tasks[0]!.threadId, mainThreadId: tasks[0]!.threadId, title: "", description: "", notifications: true, color: "purple",
  unread: false, modelSelection: { instanceId: "fake", model: "fake" }, tasks, messages: [],
} as unknown as Bot);

const pepper = bot("pepper", "Pepper", [
  task("main", FIRST_MESSAGE),
  task("cards", "UI cards: implement-spec", ["pepper", "main"], { createdAt: 2 }),
  task("grid", "Card grid", ["pepper", "cards"], { createdAt: 3 }),
  task("hover", "Card hover states", ["pepper", "cards"], { createdAt: 4, busy: true }),
]);
const pepperElsewhere = bot("server-a-pepper", "Pepper", [task("elsewhere-main", "hello"), task("review", "Review the grid", ["pepper", "cards"])]);
const otto = bot("otto", "Otto", [
  task("otto-main", "hello otto"),
  task("job", "Release notes", undefined, { openedBy: { botId: "pepper", name: "Pepper", kind: "work", at: 2, threadId: "cards" } }),
  task("pictures", "Find pictures", ["otto", "job"]),
]);
const peppers = [pepper, pepperElsewhere];

let host: HTMLDivElement;
let root: Root;
const onToggle = vi.fn();
const click = (element: Element | null) => flushSync(() => (element as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true })));
const on = (owner: Bot, threadId: string, bots = peppers) => {
  const shown = { ...owner, threadId } as Bot;
  fixture.state = { ...fixture.state, bots: bots.map((each) => (each.id === owner.id ? shown : each)) };
  flushSync(() => root.render(createElement(ChatHeadPill, { bot: shown, avatar: { state: "idle", motion: "none", motionKey: 0, animated: false } as never, onToggle })));
};
const path = () => [...host.querySelectorAll("[data-chathead-group] > button, [data-chathead-group] > div > button")]
  .map((button) => button.textContent || button.getAttribute("aria-label"));
const switchedTo = () => fixture.dispatch.mock.calls.map(([action]) => action).filter((action) => action.type === "switchTask").map((action) => `${action.botId}/${action.threadId}`);
const treeRows = () => [...host.querySelectorAll("[data-conversation-switcher] [role=menuitem]")].map((row) => row.querySelector("span")!.textContent);

beforeEach(async () => {
  fixture.dispatch.mockReset();
  onToggle.mockReset();
  fixture.phone = false;
  fixture.state = { ...(await import("@/state/store")).initialState, bots: peppers };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("the thread path in the header pill", () => {
  it("names the bot, the thread that started this one and this thread, and opens the one above on a click", () => {
    on(pepper, "cards");
    expect(path()).toEqual(["Pepper", "Main chat", "UI cards: implement-spec"]);
    click(host.querySelector("[data-chathead-ancestor]"));
    expect(switchedTo()).toEqual(["pepper/main"]);
  });

  it("calls a bot's main chat Main chat wherever it stands in the path, never by its first message", () => {
    on(pepper, "cards");
    expect(host.textContent).not.toContain("create a section");
    expect(host.querySelector("[data-chathead-ancestor]")!.getAttribute("title")).toBe("Main chat");
    on(pepper, "grid");
    click(host.querySelector("[data-chathead-fold]"));
    expect(host.textContent).not.toContain("create a section");
    on(pepper, "main");
    expect(path()).toEqual(["Pepper", "Main chat"]);
  });

  it("folds the threads above the nearest one into a menu, which opens the one picked", () => {
    on(pepper, "grid");
    expect(path()).toEqual(["Pepper", "Threads above", "UI cards: implement-spec", "Card grid"]);
    expect(host.querySelector("[data-chathead-levels]")).toBeNull();
    click(host.querySelector("[data-chathead-fold]"));
    const levels = [...host.querySelectorAll("[data-chathead-levels] [role=menuitem]")];
    expect(levels.map((level) => level.textContent)).toEqual(["Main chat"]);
    click(levels[0]!);
    expect(switchedTo()).toEqual(["pepper/main"]);
    expect(host.querySelector("[data-chathead-fold]")!.getAttribute("aria-expanded")).toBe("false");
  });

  it("opens the nearest thread above from its crumb", () => {
    on(pepper, "grid");
    click(host.querySelector("[data-chathead-ancestor]"));
    expect(switchedTo()).toEqual(["pepper/cards"]);
  });

  it("names the bot once when the threads above run on another device", () => {
    on(pepperElsewhere, "review");
    expect(path()).toEqual(["Pepper", "Threads above", "UI cards: implement-spec", "Review the grid"]);
    click(host.querySelector("[data-chathead-fold]"));
    expect(host.querySelector("[data-chathead-levels] [role=menuitem]")!.textContent).toBe("Main chat");
    click(host.querySelector("[data-chathead-ancestor]"));
    expect(switchedTo()).toEqual(["pepper/cards"]);
  });

  it("ends at the job another bot gave, never in that bot's own threads, and opens the two bots' chat from it", () => {
    on(otto, "pictures", [...peppers, otto]);
    expect(path()).toEqual(["Otto", "Release notes", "Find pictures"]);
    click(host.querySelector("[data-chathead-ancestor]"));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "openDm", botId: "otto", withBotId: "pepper" });
  });

  it("lists each thread under the conversation that started it in the switcher, finished ones behind their button, marks the one on screen and the one working, and opens one", () => {
    on(pepper, "grid");
    click(host.querySelector("[data-chathead-crumb]"));
    expect(treeRows()).toEqual(["Main chat", "UI cards: implement-spec", "Card hover states", "Compact chat", "Reset conversation…", "New conversation"]);
    expect(host.querySelector("[data-conversation-switcher]")!.contains(document.activeElement)).toBe(true);
    click(host.querySelector('[data-conversation-switcher] [data-fold-show="cards"]'));
    expect(treeRows().slice(0, 5)).toEqual(["Main chat", "UI cards: implement-spec", "Card hover states", "Card grid", "Review the grid"]);
    expect([...host.querySelectorAll("[data-conversation-switcher] [data-conversation]")]).toHaveLength(1);
    const row = (threadId: string) => host.querySelector(`[data-conversation-switcher] [data-child-thread="${threadId}"]`)!;
    expect(row("grid").textContent).toBe("Card grid");
    expect(row("grid").getAttribute("aria-current")).toBe("true");
    expect(row("cards").getAttribute("aria-current")).toBeNull();
    expect(row("hover").parentElement!.querySelector("[aria-label]")!.getAttribute("aria-label")).toBe("Working");
    expect(row("grid").parentElement!.querySelector("[aria-label]")).toBeNull();
    click(row("hover"));
    expect(switchedTo()).toEqual(["pepper/hover"]);
    expect(host.querySelector("[data-chathead-crumb]")!.getAttribute("aria-expanded")).toBe("false");
  });

  it("makes the whole path one crumb on a phone, which opens the tree; the face and name still open the bot panel", () => {
    fixture.phone = true;
    on(pepper, "grid");
    expect(path()).toEqual(["Pepper", "Card grid"]);
    expect(host.querySelector("[data-chathead-fold], [data-chathead-ancestor]")).toBeNull();
    click(host.querySelector("[data-chathead-pill]"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(host.querySelector("[data-conversation-switcher]")).toBeNull();
    click(host.querySelector("[data-chathead-crumb]"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(treeRows()).toEqual(["Main chat", "UI cards: implement-spec", "Card hover states", "Compact chat", "Reset conversation…", "New conversation"]);
    click(host.querySelector('[data-child-thread="cards"]'));
    expect(switchedTo()).toEqual(["pepper/cards"]);
  });
});
