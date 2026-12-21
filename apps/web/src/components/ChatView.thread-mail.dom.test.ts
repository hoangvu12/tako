// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot, InstanceInfo, Message } from "@/state/store";

const { ChatView } = await import("./ChatView");
const { BotEditorStore, initialState } = await import("@/state/store");

const at = (min: number) => Date.UTC(2026, 9, 21, 9, min);
const peerAsk = { botId: "pepper", name: "Pepper" };
type Row = Omit<Message, "id" | "at" | "parentId"> & { peerAsk?: typeof peerAsk; relayed?: true; relay?: { kind: "reply"; email: string; name: string } };
const chain = (rows: Row[]) => rows.map((row, index) => ({ ...row, id: `m${index}`, at: at(index), ...(index ? { parentId: `m${index - 1}` } : {}) })) as Message[];
const modelSelection = { instanceId: "test", model: "m" };
const chatOf = (messages: Message[], task: Partial<NonNullable<Bot["tasks"]>[number]> = {}): Bot => ({
  id: "pepper", threadId: "pepper-thread", name: "Pepper", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages, activeLeafId: messages.at(-1)!.id, modelSelection,
  tasks: [{ threadId: "pepper-thread", title: "Thread", createdAt: 1, busy: false, activity: "idle", modelSelection, approvalMode: "ask", ...task }],
});

const roots: Root[] = [];
function mount(bot: Bot): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const state: AppState = {
    ...initialState, connected: true, selectedId: bot.id, bots: [bot],
    instances: [{ instanceId: "test", driverKind: "codex", displayName: "Test", snapshot: { state: "available" } } as InstanceInfo],
    config: { features: {} } as AppState["config"],
  };
  const value = { state, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) })));
  return container;
}

let chat: HTMLElement;
let personStarted: HTMLElement;
beforeAll(async () => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  chat = mount(chatOf(chain([
    { role: "user", kind: "text", peerAsk, text: "[Thread you opened yourself from #Plan the launch. The request below is your own words, not the person's: do the work here and end with a clear result they can read.]\n\nCheck the README and the docs." },
    { role: "bot", kind: "text", text: "On it." },
    { role: "user", kind: "text", peerAsk, text: "From your parent thread #Plan the launch on Mac on Desk [thread id: parent-1]:\n\nAlso look at the changelog." },
    { role: "user", kind: "text", relayed: true, sender: { name: "Alex", member: true }, text: "#Pasted check finished [thread id: pasted-1]:\n\nHow is it going?" },
    { role: "user", kind: "text", peerAsk, text: "#README check finished [thread id: child-1]:\n\nThe README is current." },
    { role: "user", kind: "text", peerAsk, text: "#Docs check on Mac on Desk failed [thread id: child-2]:\n\nThe docs site was down." },
    { role: "user", kind: "text", peerAsk, relay: { kind: "reply", email: "other@example.org", name: "Other" }, text: "#Notes on pricing on Mac on Desk finished [thread id: c]:\n\nDone" },
  ])));
  personStarted = mount(chatOf(chain([
    { role: "user", kind: "text", peerAsk, text: "Check the README on the build box." },
    { role: "bot", kind: "text", text: "Checking." },
  ]), { parent: { botId: "pepper", threadId: "home-thread" } }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});
afterAll(() => {
  for (const root of roots) root.unmount();
  vi.unstubAllGlobals();
});

const page = () => [...chat.querySelectorAll("[data-mid]")].filter((row) => !["m3", "m6"].includes(row.getAttribute("data-mid")!)).map((row) => row.textContent).join("\n");
const line = (kind: string) => chat.querySelector<HTMLElement>(`[data-thread-mail="${kind}"]`)!;
const parts = (kind: string) => [...line(kind).children].map((part) => part.textContent);
const toggle = (kind: string) => line(kind).querySelector<HTMLButtonElement>("button[aria-expanded]")!;
const click = (kind: string) => flushSync(() => toggle(kind).click());
const NEVER_SHOWN = ["thread id", "Thread you opened yourself", "From your parent thread", "Mac", "Desk"];

describe("what a bot passes between its own threads", () => {
  it("folds each into a line that names it, with nothing written for the bot showing", () => {
    expect(parts("brief")).toEqual(["Pepper", "started this from", "#Plan the launch"]);
    expect(parts("message")).toEqual(["Pepper", "sent a message from", "#Plan the launch"]);
    expect(parts("finished")).toEqual(["README check", "finished"]);
    expect(parts("failed")).toEqual(["Docs check", "failed"]);
    for (const kind of ["brief", "message", "finished", "failed"]) expect(toggle(kind).getAttribute("aria-expanded")).toBe("false");
    for (const hidden of ["Check the README", "changelog", "The README is current", "docs site was down", ...NEVER_SHOWN]) expect(page()).not.toContain(hidden);
  });

  it("opens and closes each one's text from its chip, still without the thread id, framing or device", () => {
    for (const kind of ["brief", "message", "finished", "failed"]) click(kind);
    expect(toggle("finished").getAttribute("aria-expanded")).toBe("true");
    expect(page()).toContain("Check the README and the docs.");
    expect(page()).toContain("Also look at the changelog.");
    expect(page()).toContain("The README is current.");
    expect(page()).toContain("#Docs check failed:");
    for (const hidden of NEVER_SHOWN) expect(page()).not.toContain(hidden);
    click("finished");
    expect(page()).not.toContain("The README is current.");
  });

  it("keeps a relayed person's line as a bubble even when it reads like a result, and the bot's replies too", () => {
    expect(chat.querySelector('[data-mid="m3"] [data-thread-mail]')).toBeNull();
    expect(chat.querySelector('[data-mid="m3"] [data-chat-bubble="simple"]')?.textContent).toContain("[thread id: pasted-1]");
    expect(chat.querySelector('[data-mid="m1"] [data-chat-bubble="simple"]')?.textContent).toContain("On it.");
  });

  it("keeps a person's reply carried in under a bot as their words, whatever it says", () => {
    expect(chat.querySelector('[data-mid="m6"] [data-thread-mail]')).toBeNull();
    expect(chat.querySelector('[data-mid="m6"]')?.textContent).toContain("#Notes on pricing on Mac on Desk finished [thread id: c]:");
  });

  it("keeps the first line of a thread the person started on another device as their words", () => {
    expect(personStarted.querySelector("[data-thread-mail]")).toBeNull();
    expect(personStarted.querySelector('[data-mid="m0"] [data-chat-bubble="simple"]')?.textContent).toContain("Check the README on the build box.");
  });
});
