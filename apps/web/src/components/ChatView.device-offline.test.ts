// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type AppState, type Bot, type Group, type Message } from "../state/store";
import { ChatView } from "./ChatView";
import { FromOwner } from "./FromOwner";
import { GroupView } from "./GroupView";
import { OnBotDevice } from "./OnBotDevice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; vi.unstubAllGlobals(); document.body.innerHTML = ""; });

it("in a bot's chat whose device is offline, says so where the composer was and sends nothing; the composer comes back with the device", async () => {
  setLocale("en");
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const hello: Message = { id: "hello", kind: "text", role: "bot", text: "Hi there", at: 1 };
  const bot: Bot = { id: "bot", threadId: "thread", name: "Juniper", title: "", description: "", color: "green", device: { id: "laptop-c", name: "laptop-c" }, deviceOffline: true,
    modelSelection: { instanceId: "fake", model: "fake" }, notifications: true, unread: false, messages: [hello], activeLeafId: hello.id };
  let state: AppState = { ...initialState, connected: true, selectedId: bot.id, bots: [bot] };
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const draw = () => root!.render(createElement(BotEditorStore, { value: { state, dispatch: vi.fn(),
    flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
    children: createElement(ChatView, { bot: state.bots[0]! }) }));
  await act(async () => draw());

  expect(host.querySelector('[data-mid="hello"]'), "the chat still shows").not.toBeNull();
  expect(host.querySelector("[role=status][data-device-offline-composer]")?.textContent).toBe("laptop-c is offline. You can write to Juniper once it's back.");
  expect(host.querySelector("[data-tour=composer] textarea"), "nothing to send from").toBeNull();

  state = { ...state, bots: [{ ...bot, deviceOffline: false }] };
  await act(async () => draw());
  expect(host.querySelector("[data-device-offline-composer]")).toBeNull();
  expect(host.querySelector("[data-tour=composer] textarea")).not.toBeNull();
});

const question: Message = { id: "ask", kind: "options", role: "bot", at: 2, card: { title: "What should I help you with first?", subtitle: "", options: ["Email", "Research"], requestId: "q1" } } as Message;
const controls = (host: Element) => [...host.querySelectorAll<HTMLButtonElement>('[data-mid="ask"] button')];
const usable = (button: HTMLButtonElement) => !button.disabled && !button.closest("fieldset:disabled");
const acts = (host: Element, id: string) => [...host.querySelectorAll(`[data-mid="${id}"] button`)].map((button) => button.getAttribute("aria-label") ?? "").filter((name) => /reply|reaction|edit/i.test(name));
const away = { device: { id: "laptop-c", name: "laptop-c" }, deviceOffline: true };

async function draw(element: ReactElement, state: Partial<AppState>) {
  setLocale("en");
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(createElement(BotEditorStore, { value: { state: { ...initialState, connected: true, ...state }, dispatch: vi.fn(),
    flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }, children: element })));
  return host;
}

it.each([[true, false], [false, true]])("offline %s: the question in a bot's chat can be answered: %s", async (deviceOffline, answerable) => {
  const said: Message = { id: "said", kind: "text", role: "user", text: "Hello", at: 1 };
  const bot: Bot = { id: "bot", threadId: "thread", name: "Juniper", title: "", description: "", color: "green", ...away, deviceOffline,
    modelSelection: { instanceId: "fake", model: "fake" }, notifications: true, unread: false, messages: [said, { ...question, parentId: said.id }], activeLeafId: question.id };
  const host = await draw(createElement(OnBotDevice, { of: bot, children: createElement(ChatView, { bot }) }), { bots: [bot], selectedId: bot.id });
  expect(controls(host).length).toBeGreaterThan(1);
  expect(controls(host).some(usable)).toBe(answerable);
  expect(acts(host, "said").length > 0).toBe(answerable);
});

it.each([[true, false], [false, true]])("offline %s: a message in a group chat can be replied to and reacted to: %s", async (deviceOffline, answerable) => {
  const juniper = { id: "bot", threadId: "thread", name: "Juniper", title: "", description: "", color: "green", modelSelection: { instanceId: "fake", model: "fake" }, notifications: true, unread: false, messages: [] } as Bot;
  const group: Group = { id: "desk", threadId: "desk-thread", name: "Field desk", memberIds: [juniper.id], messages: [{ id: "note", kind: "text", role: "bot", text: "The visit is on Thursday", at: 1, from: { botId: juniper.id, name: "Juniper", color: "green" } }],
    defaultResponder: { kind: "mentions" }, bulletin: "", unread: false, createdAt: 1, setupCompletedAt: 1, ...away, deviceOffline };
  const host = await draw(createElement(FromOwner, { group, children: createElement(GroupView, { group }) }), { groups: [group], bots: [juniper] });
  expect(acts(host, "note")).toEqual(answerable ? expect.arrayContaining(["Reply to message", "Add reaction"]) : []);
});

it("in a group chat whose device is offline, keeps the messages, turns the question off and says so at the bottom", async () => {
  const group: Group = { id: "desk", threadId: "desk-thread", name: "Field desk", memberIds: [], messages: [{ id: "note", kind: "text", role: "user", text: "Plan the visit", at: 1 }, { ...question, from: { botId: "bot", name: "Juniper", color: "green" } }],
    defaultResponder: { kind: "mentions" }, bulletin: "", unread: false, createdAt: 1, ...away, fromIndex: true };
  const host = await draw(createElement(FromOwner, { group, children: createElement(GroupView, { group }) }), { groups: [group] });
  expect(host.textContent).toContain("Plan the visit");
  expect(controls(host).length).toBeGreaterThan(1);
  expect(controls(host).some(usable)).toBe(false);
  const lines = [...host.querySelectorAll("[role=status]")].filter((line) => line.textContent!.includes("offline"));
  expect(lines.map((line) => line.textContent)).toEqual(["laptop-c is offline. You can write to Field desk once it's back."]);
  expect([...host.querySelectorAll("textarea")].filter((field) => !field.closest("fieldset:disabled"))).toEqual([]);
});

it.each([[false, true], [true, false]])("in a paired desktop's chat header, offline %s: the model can be changed and the reply stopped: %s", async (deviceOffline, works) => {
  vi.stubGlobal("duskDesktop", { remoteClient: { active: true } });
  const bot: Bot = { id: "bot", threadId: "thread", name: "Juniper", title: "", description: "", color: "green", ...away, deviceOffline, busy: true,
    modelSelection: { instanceId: "fake", model: "fake" }, notifications: true, unread: false, messages: [] };
  const host = await draw(createElement(OnBotDevice, { of: bot, children: createElement(ChatView, { bot }) }), { bots: [bot], selectedId: bot.id });
  expect(usable(host.querySelector<HTMLButtonElement>("[data-tour=model]")!)).toBe(works);
  expect(host.querySelector('[title="Stop this turn"]') !== null).toBe(works);
});
