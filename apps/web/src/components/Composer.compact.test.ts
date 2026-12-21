// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { initialState, StoreProvider, type Bot, type InstanceInfo } from "@/state/store";
import { restoreComposerDraft } from "@/lib/drafts";
import { Composer } from "./Composer";

const ENGINE = "claude-3f0c2b1e-9d1a-4c55-8a51-0a3a6f1e2b7c";
const engine = { instanceId: ENGINE, driverKind: "claudeAgent", displayName: "Claude", capabilities: { agentsMcp: true } } as InstanceInfo;
const usage = { input: 338_043, output: 4_000, costUsd: null, turns: 12, context: { tokens: 338_043, window: 1_000_000 } };
const tasks = [
  { threadId: "main-thread", title: "Main", createdAt: 1, usage },
  { threadId: "worker-thread", title: "Fix the build", createdAt: 2, parent: { botId: "atlas", threadId: "main-thread" }, usage },
];
const atlas = (threadId: string): Bot => ({
  id: "atlas", threadId, mainThreadId: "main-thread", tasks, name: "Atlas", title: "", description: "",
  color: "blue", notifications: false, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: ENGINE, model: "fake" },
});

type Sent = { path: string; method: string; body: unknown };
let sent: Sent[];
let root: Root;
let container: HTMLDivElement;
let phone: boolean;

const open = (bot: Bot) => {
  initialState.bots = [bot];
  flushSync(() => root.render(createElement(StoreProvider, null, createElement(Composer, { bot }))));
  return `bot:${bot.id}:${bot.threadId}`;
};
const input = () => container.querySelector("textarea")!;
const fill = (draftId: string, text: string) => {
  flushSync(() => restoreComposerDraft(draftId, { text, attachments: [] }));
  input().setSelectionRange(text.length, text.length);
  flushSync(() => input().dispatchEvent(new KeyboardEvent("keyup", { key: "x", bubbles: true })));
};
const enter = () => flushSync(() => input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
const options = () => [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];
const posts = () => sent.filter((request) => request.method === "POST");
const ring = () => container.querySelector('[role="img"][aria-label^="Context window"]');

beforeEach(() => {
  sent = [];
  phone = false;
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    sent.push({ path, method, body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body });
    if (method === "GET") return new Promise(() => {});
    return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 202 }));
  });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: phone && query.includes("max-width: 767.98px"), addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  initialState.instances = [engine];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  for (const threadId of ["main-thread", "worker-thread"]) restoreComposerDraft(`bot:atlas:${threadId}`, { text: "", attachments: [] });
  initialState.bots = [];
  initialState.instances = [];
  vi.unstubAllGlobals();
});

describe("compacting a chat from the composer", () => {
  it.each([["the bot's main chat", "main-thread"], ["a worker thread", "worker-thread"]])("asks the server to compact %s on /compact with what to keep, sends no message and empties the field", async (_chat, threadId) => {
    const draft = open(atlas(threadId));
    fill(draft, "/co");
    expect(options().find((option) => option.textContent?.includes("/compact"))?.textContent).toContain("Summarize this chat");
    fill(draft, "/compact keep the failing test names");
    enter();
    await vi.waitFor(() => expect(posts()).toContainEqual({
      path: "/api/bots/atlas/compact", method: "POST", body: { threadId, focus: "keep the failing test names" },
    }));
    expect(posts().some((request) => request.path.endsWith("/messages"))).toBe(false);
    expect(input().value).toBe("");
  });
});

describe("the context ring", () => {
  it.each([
    ["the bot's main chat on a wide screen", "main-thread", false], ["a worker thread on a wide screen", "worker-thread", false],
    ["the bot's main chat on a phone", "main-thread", true], ["a worker thread on a phone", "worker-thread", true],
  ])("shows how full %s is", (_chat, threadId, onPhone) => {
    phone = onPhone;
    open(atlas(threadId));
    expect(ring()?.getAttribute("aria-label")).toBe("Context window, 34% full");
  });
});
