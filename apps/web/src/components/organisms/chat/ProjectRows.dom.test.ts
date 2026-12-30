// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { typeInto } from "@/testing/type-into";
import { ConversationsCard } from "@/components/organisms/bot-panel/ConversationsCard";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type Action, type Bot, type Task } from "@/state/store";

const task = (threadId: string, title: string, createdAt: number, extra: Partial<Task> = {}): Task => ({ threadId, title, createdAt, updatedAt: createdAt, ...extra });
const started = (parent: string, extra: Partial<Task> = {}): Partial<Task> => ({ openedBy: { botId: "ada", name: "Ada", threadId: parent, at: 1 }, background: true, ...extra });
const bot = (tasks: Task[]): Bot => ({
  id: "ada", name: "Ada", threadId: "main", mainThreadId: "main", title: "", description: "", notifications: true, color: "purple",
  unread: false, modelSelection: { instanceId: "fake", model: "fake" }, tasks, messages: [],
});
const garden = { id: "p1", name: "garden", formerIds: ["p1-before"], copies: [] }, orchard = { id: "p2", name: "orchard", copies: [] }, unused = { id: "p3", name: "attic", copies: [] };

let host: HTMLDivElement, root: Root;
let dispatched: Action[], sent: Array<{ method: string; path: string; body: unknown }>;
beforeEach(() => {
  forgetAnswers();
  dispatched = [];
  sent = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (init?.method === "PATCH") sent.push({ method: init.method, path, body: JSON.parse(String(init.body)) });
    return Response.json(path === "/api/devices" ? { devices: [{ id: "shed", name: "Shed PC", self: false, online: true }] } : { projects: [garden, orchard, unused] });
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const show = (shown: Bot) => {
  const store = { state: { ...initialState, bots: [shown] }, dispatch: (action: Action) => { dispatched.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value: store, children: createElement(ConversationsCard, { bot: shown }) })));
};
const project = (id: string) => host.querySelector<HTMLElement>(`[data-project="${id}"]`)!;
const names = (within: string) => [...host.querySelectorAll(`[data-fold-tree="${within}"] [data-child-thread]`)].map((row) => row.textContent);
const press = (element: Element | null) => flushSync(() => { (element as HTMLElement).click(); });

it("gives each project one row with the number of its threads, and leaves work without one under the main chat", async () => {
  show(bot([
    task("main", "Hello", 1),
    task("fix", "Fix the gate", 2, started("main", { project: "p1", busy: true })), task("look", "Look at the gate", 3, started("fix", { busy: true })), task("old", "Paint the fence", 4, started("main", { project: "p1-before" })),
    task("trees", "Count the trees", 5, started("main", { project: "p2" })),
    task("plain", "Look up a date", 6, started("main", { busy: true })), task("gone", "Sort the shed", 7, started("main", { project: "removed", busy: true })),
  ]));
  await vi.waitFor(() => expect(host.querySelectorAll("[data-project]")).toHaveLength(2));
  expect([project("p1").textContent, project("p2").textContent]).toEqual(["garden2", "orchard1"]);
  expect(names("main")).toEqual(["Look up a date", "Sort the shed"]);
  expect(names("project:p1")).toEqual(["Fix the gate1", "Look at the gate"]);
  expect(names("project:p2")).toEqual([]);
});

it("shows on a folded project that something in it runs, or that it needs the person", async () => {
  const threads = (activity: Task["activity"]) => bot([task("main", "Hello", 1), task("fix", "Fix the gate", 2, started("main", { project: "p1", busy: true, activity }))]);
  show(threads("working"));
  await vi.waitFor(() => expect(project("p1")).not.toBeNull());
  press(project("p1").querySelector("[aria-expanded]"));
  expect(project("p1").querySelector("[aria-label=Working]")).not.toBeNull();
  show(threads("waiting-on-you"));
  expect(project("p1").querySelector("[aria-label='Needs you']")).not.toBeNull();
});

it("keeps the person's own chats listed in their project, and shows on the folded row that one is unread", async () => {
  show(bot([task("main", "Hello", 1), task("mine", "Roses", 2, { project: "p1", unread: true }), task("quiet", "Tulips", 3, { project: "p1" })]));
  await vi.waitFor(() => expect(host.querySelectorAll('[data-fold-tree="project:p1"] [data-child-thread]')).toHaveLength(2));
  expect(project("p1").textContent).not.toContain("Unread");
  press(project("p1").querySelector("[aria-expanded]"));
  expect(project("p1").textContent).toContain("Unread");
});

it("opens a chat of the person's own from its project", async () => {
  show(bot([task("main", "Hello", 1), task("mine", "Roses", 2, { project: "p1", unread: true })]));
  await vi.waitFor(() => expect(names("project:p1")).toHaveLength(1));
  press(host.querySelector('[data-child-thread="mine"]'));
  expect(dispatched).toContainEqual(expect.objectContaining({ type: "switchTask", threadId: "mine" }));
});

it("renames a project from its menu, and Enter saves it", async () => {
  show(bot([task("main", "Hello", 1), task("fix", "Fix the gate", 2, started("main", { project: "p1", busy: true }))]));
  await vi.waitFor(() => expect(project("p1")).not.toBeNull());
  flushSync(() => { project("p1").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
  await vi.waitFor(() => expect(document.querySelector("[role=menuitem]")?.textContent).toBe("Rename"));
  press(document.querySelector("[role=menuitem]"));
  const field = await vi.waitFor(() => { const found = host.querySelector<HTMLInputElement>('[data-project="p1"] input'); expect(found).not.toBeNull(); return found!; });
  typeInto(field, "Kitchen garden");
  flushSync(() => { field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  await vi.waitFor(() => expect(sent).toEqual([{ method: "PATCH", path: "/api/projects/p1", body: { name: "Kitchen garden" } }]));
});

it("shows somebody who only chats the same list as before", async () => {
  show(bot([task("main", "Hello", 1), task("side", "Ramen spots", 2)]));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(host.querySelector("[data-project]")).toBeNull();
  expect([...host.querySelectorAll("[data-conversation]")].map((row) => row.getAttribute("data-conversation"))).toEqual(["main", "side"]);
});

it("shows the computer's name on a thread that runs on another one", async () => {
  show(bot([task("main", "Hello", 1), task("fix", "Fix the gate", 2, started("main", { project: "p1", busy: true, hostedOn: "shed" })), task("look", "Look at the gate", 3, started("main", { project: "p1", busy: true }))]));
  await vi.waitFor(() => expect(names("project:p1")).toEqual(["Fix the gateShed PC", "Look at the gate"]));
});

it("keeps the row of the open thread in place when it ends, and folds it once another chat is open", async () => {
  const garden = (openId: string, busy: boolean, others: boolean) => ({ ...bot([
    task("main", "Hello", 1), task("fix", "Fix the gate", 2, started("main", { project: "p1", busy })), task("look", "Look at the gate", 3, started("fix", { busy })), task("paint", "Paint the fence", 4, started("main", { project: "p1", busy: others })),
    task("water", "Water the beds", 5, started("main", { project: "p1", busy: true })),
  ]), threadId: openId });
  show(garden("look", true, true));
  await vi.waitFor(() => expect(names("project:p1")).toHaveLength(4));
  show(garden("look", false, false));
  expect(names("project:p1")).toEqual(["Fix the gate1", "Look at the gate", "Water the beds"]);
  show(garden("main", false, false));
  expect(names("project:p1")).toEqual(["Water the beds"]);
});

it("offers no more conversations when the open one is the only one past the fifth", () => {
  const six = ["main", "one", "two", "three", "four", "five"].map((id, at) => task(id, `Chat ${id}`, 10 - at));
  show({ ...bot(six), threadId: "five" });
  expect([...host.querySelectorAll("[data-conversation]")]).toHaveLength(6);
  expect(host.querySelector("[data-panel-action=conversations-more]")).toBeNull();
  show(bot(six));
  expect(host.querySelector("[data-panel-action=conversations-more]")?.textContent).toBe("Show 1 more");
});
