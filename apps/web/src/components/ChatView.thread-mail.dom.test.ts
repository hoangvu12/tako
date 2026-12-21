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
const rows: (Omit<Message, "id" | "at" | "parentId"> & { peerAsk?: typeof peerAsk })[] = [
  { role: "user", kind: "text", peerAsk, text: "[Thread you opened yourself from #Plan the launch. The request below is your own words, not the person's: do the work here and end with a clear result they can read.]\n\nCheck the README and the docs." },
  { role: "bot", kind: "text", text: "On it." },
  { role: "user", kind: "text", peerAsk, text: "From your parent thread #Plan the launch on Laptop [thread id: parent-1]:\n\nAlso look at the changelog." },
  { role: "user", kind: "text", text: "#Pasted check finished [thread id: pasted-1]:\n\nHow is it going?" },
  { role: "user", kind: "text", peerAsk, text: "#README check finished [thread id: child-1]:\n\nThe README is current." },
  { role: "user", kind: "text", peerAsk, text: "#Docs check failed [thread id: child-2]:\n\nThe docs site was down." },
];
const messages = rows.map((row, index) => ({ ...row, id: `m${index}`, at: at(index), ...(index ? { parentId: `m${index - 1}` } : {}) })) as Message[];
const bot: Bot = {
  id: "pepper", threadId: "pepper-thread", name: "Pepper", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages, activeLeafId: messages.at(-1)!.id, modelSelection: { instanceId: "test", model: "m" },
  tasks: [{ threadId: "pepper-thread", title: "Thread", createdAt: 1, busy: false, activity: "idle", modelSelection: { instanceId: "test", model: "m" }, approvalMode: "ask" }],
};

let root: Root;
beforeAll(async () => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const state: AppState = {
    ...initialState, connected: true, selectedId: "pepper", bots: [bot],
    instances: [{ instanceId: "test", driverKind: "codex", displayName: "Test", snapshot: { state: "available" } } as InstanceInfo],
    config: { features: {} } as AppState["config"],
  };
  const value = { state, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) })));
  await new Promise((resolve) => setTimeout(resolve, 0));
});
afterAll(() => {
  root.unmount();
  vi.unstubAllGlobals();
});

const page = () => [...document.querySelectorAll("[data-mid]")].filter((row) => row.getAttribute("data-mid") !== "m3").map((row) => row.textContent).join("\n");
const line = (kind: string) => document.querySelector<HTMLElement>(`[data-thread-mail="${kind}"]`)!;
const parts = (kind: string) => [...line(kind).children].map((part) => part.textContent);
const toggle = (kind: string) => line(kind).querySelector<HTMLButtonElement>("button[aria-expanded]")!;
const click = (kind: string) => flushSync(() => toggle(kind).click());

describe("what a bot passes between its own threads", () => {
  it("folds each into a line that names it, with nothing written for the bot showing", () => {
    expect(parts("brief")).toEqual(["Pepper", "started this from", "#Plan the launch"]);
    expect(parts("message")).toEqual(["Pepper", "sent a message from", "#Plan the launch"]);
    expect(parts("finished")).toEqual(["README check", "finished"]);
    expect(parts("failed")).toEqual(["Docs check", "failed"]);
    for (const kind of ["brief", "message", "finished", "failed"]) expect(toggle(kind).getAttribute("aria-expanded")).toBe("false");
    for (const hidden of ["Check the README", "changelog", "The README is current", "docs site was down", "thread id", "Thread you opened yourself", "on Laptop"]) {
      expect(page()).not.toContain(hidden);
    }
  });

  it("opens and closes each one's text from its chip, still without the thread id or framing", () => {
    click("brief");
    click("message");
    click("finished");
    expect(toggle("finished").getAttribute("aria-expanded")).toBe("true");
    expect(page()).toContain("Check the README and the docs.");
    expect(page()).toContain("Also look at the changelog.");
    expect(page()).toContain("The README is current.");
    for (const hidden of ["thread id", "Thread you opened yourself", "on Laptop", "From your parent thread"]) expect(page()).not.toContain(hidden);
    click("finished");
    expect(page()).not.toContain("The README is current.");
  });

  it("keeps the person's own line as a bubble even when it reads like a result, and the bot's replies too", () => {
    expect(document.querySelector('[data-mid="m3"] [data-thread-mail]')).toBeNull();
    expect(document.querySelector('[data-mid="m3"] [data-chat-bubble="simple"]')?.textContent).toContain("[thread id: pasted-1]");
    expect(document.querySelector('[data-mid="m1"] [data-chat-bubble="simple"]')?.textContent).toContain("On it.");
  });
});
