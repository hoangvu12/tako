// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot, Task } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), state: undefined as unknown as AppState }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  fixture.state = original.initialState;
  return { ...original, useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) };
});

const { ConversationsCard } = await import("./bot-panel/ConversationsCard");
const { BotConversations } = await import("./bot-panel/Conversations");
const { ParentThread } = await import("./ChildThreads");
const { BotDmsCard } = await import("./BotDms");

const task = (threadId: string, title: string, extra: Partial<Task> = {}): Task => ({ threadId, title, createdAt: 1, updatedAt: 1, ...extra });
const bot = (id: string, name: string, tasks: Task[], extra: Partial<Bot> = {}): Bot => ({
  id, name, threadId: tasks[0]!.threadId, mainThreadId: tasks[0]!.threadId, title: "", description: "", notifications: true, color: "purple",
  unread: false, modelSelection: { instanceId: "fake", model: "fake" }, tasks, messages: [], ...extra,
} as unknown as Bot);

const asked = (threadId = "plan") => ({ botId: "helper", name: "dusk bot", kind: "work" as const, at: 2, threadId });
const running = { subagent: { status: "running" as const } };
const helper = bot("helper", "dusk bot", [
  task("plan", "Plan the release"),
  task("draft", "Draft the notes", { parent: { botId: "helper", threadId: "plan" }, ...running }),
  task("spelling", "Check the spelling", { parent: { botId: "helper", threadId: "plan" }, subagent: { status: "done" } }),
  task("from-ada", "@Ada", { openedBy: { botId: "ada", name: "Ada", kind: "pair", at: 2 }, updatedAt: 4 }),
  task("ada-asked", "Look up the date", { parent: { botId: "helper", threadId: "from-ada" }, ...running }),
]);
const ada = bot("ada", "Ada", [
  task("ada-main", "Ada"),
  task("ada-work", "Release notes", { openedBy: asked(), updatedAt: 5 }),
  task("ada-older", "Last month's notes", { openedBy: asked(), updatedAt: 3 }),
  task("ada-pictures", "Find pictures", { parent: { botId: "ada", threadId: "ada-work" }, ...running }),
]);
const bo = bot("bo", "Bo", [task("bo-main", "Bo"), task("bo-work", "Changelog", { openedBy: asked(), busy: true, updatedAt: 9 })]);
const elsewhere = bot("server-a-helper", "dusk bot", [task("server-a-main", "Hello"), task("count", "Count files", { parent: { botId: "helper", threadId: "plan" }, ...running })], { sidebarHidden: true });

let host: HTMLDivElement;
let root: Root;
const show = (node: ReturnType<typeof createElement>) => flushSync(() => root.render(node));
const click = (element: Element | null) => flushSync(() => (element as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true })));
const altLeft = (target: EventTarget = window) => {
  const event = new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, bubbles: true, cancelable: true });
  flushSync(() => target.dispatchEvent(event));
  return event;
};
const toPlan = [{ type: "select", id: "helper" }, { type: "switchTask", botId: "helper", threadId: "plan" }];
const switched = () => fixture.dispatch.mock.calls.map(([action]) => action).filter((action) => action.type === "switchTask" || action.type === "select");

beforeEach(async () => {
  fixture.dispatch.mockReset();
  fixture.state = { ...(await import("@/state/store")).initialState, bots: [helper, ada, bo, elsewhere] };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("child threads", () => {
  it("nests what a conversation started under it, here and on another Device, without the bot's own name, and opens each", () => {
    show(createElement(ConversationsCard, { bot: helper }));
    const nested = host.querySelector('[data-fold-tree="plan"]')!;
    expect([...nested.querySelectorAll("[data-child-thread]")].map((row) => row.textContent)).toEqual(["Draft the notes", "Count filesdusk bot"]);
    click(nested.querySelector('[data-child-thread="count"]'));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "openTab", tab: { kind: "helper", botId: "server-a-helper", threadId: "count", name: "Count files" } });
  });

  it("hides a conversation's finished ones behind a button that shows them", () => {
    show(createElement(ConversationsCard, { bot: helper }));
    expect(host.querySelector('[data-child-thread="spelling"]')).toBeNull();
    click(host.querySelector('[data-fold-show="plan"]'));
    expect(host.querySelector('[data-child-thread="spelling"]')!.textContent).toBe("Check the spelling");
  });

  it("nests them in the classic threads list too", () => {
    show(createElement(BotConversations, { bot: helper }));
    expect(host.querySelectorAll('[data-conversation="plan"] [data-child-thread]')).toHaveLength(2);
  });

  it("gives every other bot one row, newest first, whatever number of conversations the two had, and nests only this bot's own subagents under it", () => {
    show(createElement(BotDmsCard, { bot: helper }));
    expect([...host.querySelectorAll("[data-bot-dm]")].map((row) => row.getAttribute("data-bot-dm"))).toEqual(["bo", "ada"]);
    expect([...host.querySelectorAll('[data-fold-tree="dm:ada"] [data-child-thread]')].map((row) => row.textContent)).toEqual(["Look up the date"]);
    expect(host.querySelector("[data-child-thread=ada-work], [data-child-thread=ada-older]")).toBeNull();
    show(createElement(BotDmsCard, { bot: ada }));
    expect([...host.querySelectorAll('[data-fold-tree="dm:helper"] [data-child-thread]')].map((row) => row.textContent)).toEqual(["Find pictures"]);
    show(createElement(ConversationsCard, { bot: helper }));
    expect(host.querySelector("[data-child-thread=ada-work], [data-child-thread=bo-work]")).toBeNull();
  });

  it("opens the conversation with the other bot from its row, and shows no such group to a bot that has none", () => {
    show(createElement(BotDmsCard, { bot: helper }));
    click(host.querySelector('[data-bot-dm="ada"] button'));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "openTab", tab: expect.objectContaining({ botId: "ada", threadId: "ada-work" }) });
    show(createElement(BotDmsCard, { bot: elsewhere }));
    expect(host.innerHTML).toBe("");
  });

  it("links a child back to the thread that started it, wherever the child runs", () => {
    show(createElement(ParentThread, { bot: { ...elsewhere, threadId: "count" }, drawLink: true }));
    const link = host.querySelector('[data-parent-thread="plan"]')!;
    expect(link.textContent).toBe("From #Plan the release");
    click(link);
    expect(switched()).toContainEqual({ type: "select", id: "helper" });
  });

  it("goes up to the thread that started this one on Alt+Left, with or without the link drawn", () => {
    show(createElement(ParentThread, { bot: { ...elsewhere, threadId: "count" }, drawLink: false }));
    expect(host.innerHTML).toBe("");
    expect(altLeft().defaultPrevented).toBe(true);
    expect(switched()).toEqual(toPlan);
  });

  it("leaves Alt+Left to a field that holds text, and to a thread nothing started", () => {
    show(createElement(ParentThread, { bot: { ...elsewhere, threadId: "count" }, drawLink: false }));
    const field = document.createElement("textarea");
    host.append(field);
    field.value = "half a sentence";
    expect(altLeft(field).defaultPrevented).toBe(false);
    expect(switched()).toEqual([]);
    field.value = "";
    altLeft(field);
    expect(switched()).toEqual(toPlan);
    field.remove();
    fixture.dispatch.mockReset();
    show(createElement(ParentThread, { bot: ada, drawLink: false }));
    expect(altLeft().defaultPrevented).toBe(false);
    expect(switched()).toEqual([]);
  });

  it("leaves threads with no parent as they were", () => {
    show(createElement(ParentThread, { bot: ada, drawLink: true }));
    expect(host.innerHTML).toBe("");
    show(createElement(ConversationsCard, { bot: bot("two", "Two", [task("two-main", "Two"), task("two-side", "Side", { side: true })]) }));
    expect(host.querySelector("[data-fold-tree]")).toBeNull();
    expect(host.querySelectorAll("[data-conversation]")).toHaveLength(2);
    show(createElement(ConversationsCard, { bot: bot("lone", "Lone", [task("lone-main", "Lone")]) }));
    expect(host.innerHTML).toBe("");
  });
});
