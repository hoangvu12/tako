// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot, InstanceInfo, Message } from "@/state/store";

vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" }, localComputer: { available: false } }, ready: true }),
  useCaptionChrome: () => ({}),
}));
vi.mock("@/lib/cloud-guest", () => ({ useCanWriteIn: () => true, useReactor: () => "user" }));
vi.mock("./ModelPicker", () => ({ ModelPicker: () => null }));

const { ChatView } = await import("./ChatView");
const { BotEditorStore, initialState } = await import("@/state/store");

const at = new Date(2026, 9, 27, 18, 59, 0).getTime();
const said = (id: string, text: string, offset: number, terminal = false): Message =>
  ({ id, at: at + offset, role: "bot", kind: "text", text, turnId: "turn-1", turnTerminal: terminal });
const step = (id: string, name: string, offset: number): Message =>
  ({ id, at: at + offset, role: "bot", kind: "activity", tool: { name, ok: true }, turnId: "turn-1" });
const asked: Message = { id: "ask", at, role: "user", kind: "text", text: "What are the 3 best AI meeting note-takers for a 10-person startup?" };
const messages: Message[] = [
  asked,
  said("ack", "I'll check current pricing since this changes often.", 9_000),
  step("search", "WebSearch", 10_000),
  step("fetch", "WebFetch", 14_000),
  said("helper", "I'll spin up a research specialist to dig into the free tiers.", 16_000),
  step("fetch-2", "WebFetch", 20_000),
  said("answer", "Fathom, Fireflies and Granola are the three to look at.", 29_000, true),
].map((message, index, all): Message => ({ ...message, parentId: all[index - 1]?.id }));
const bot: Bot = {
  id: "maus", threadId: "maus-thread", name: "Dusk", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages, activeLeafId: "answer", modelSelection: { instanceId: "test", model: "m" },
  tasks: [{ threadId: "maus-thread", title: "Thread", createdAt: 1, busy: false, activity: "idle", modelSelection: { instanceId: "test", model: "m" }, approvalMode: "ask" }],
};

function mount(showToolCalls: boolean) {
  const state: AppState = {
    ...initialState,
    connected: true,
    selectedId: "maus",
    bots: [bot],
    instances: [{ instanceId: "test", driverKind: "claude", displayName: "Claude", snapshot: { state: "available" } } as InstanceInfo],
    config: { features: { showToolCalls, advancedMode: showToolCalls } } as unknown as AppState["config"],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const value = { state, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) })));
  return { container, unmount: () => { root.unmount(); container.remove(); } };
}

const transcript = (container: HTMLElement) => container.querySelector<HTMLElement>("[role=log]")!;
const rows = (container: HTMLElement) => [...transcript(container).querySelectorAll<HTMLElement>("[data-mid]")].map((row) => row.dataset.mid);

afterEach(() => vi.unstubAllGlobals());

describe("a finished turn in a conversation", () => {
  it("keeps the bot's progress lines above its answer, with no chip when steps are hidden", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    const { container, unmount } = mount(false);
    try {
      expect(rows(container)).toEqual(["ask", "ack", "helper", "answer"]);
      const text = transcript(container).textContent ?? "";
      expect(text).toContain("I'll check current pricing since this changes often.");
      expect(text).toContain("I'll spin up a research specialist");
      expect(text.indexOf("I'll check current pricing")).toBeLessThan(text.indexOf("Fathom, Fireflies and Granola"));
      expect(text).not.toContain("Worked for");
      expect(transcript(container).querySelector("button[data-run-toggle]")).toBeNull();
    } finally { unmount(); }
  });

  it("folds its steps and the lines between them into one Worked-for line in advanced mode, in order", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    const { container, unmount } = mount(true);
    try {
      expect(rows(container)).toEqual(["ask", "ack", "answer"]);
      const heads = [...transcript(container).querySelectorAll<HTMLButtonElement>("[data-advanced-turn] .adv-turn-head")];
      expect(heads.map((head) => head.textContent)).toEqual(["Worked for 29s3 steps"]);
      flushSync(() => heads[0]!.click());
      expect(rows(container)).toEqual(["ask", "ack", "helper", "fetch-2", "answer"]);
      flushSync(() => transcript(container).querySelector<HTMLButtonElement>(".adv-explore > button")!.click());
      expect(rows(container)).toEqual(["ask", "ack", "search", "fetch", "helper", "fetch-2", "answer"]);
    } finally { unmount(); }
  });
});

const brief: Message = { id: "brief", at, role: "user", kind: "text", text: "Map the repo's data model", peerAsk: { botId: "maus", name: "Dusk" } };
const call = (id: string, offset: number, ok?: boolean): Message =>
  ({ id, at: at + offset, role: "bot", kind: "activity", tool: { name: "Bash", itemId: id, input: `ls ${id}`, ...(ok === undefined ? {} : { ok }) }, turnId: "toolu_agent" });
const working: Bot = { ...bot, messages: [brief, call("ls-1", 2_000, true), call("ls-2", 4_000)], activeLeafId: undefined };
const subagent: Bot = { ...working, tasks: [{ ...bot.tasks![0]!, parent: { botId: "maus", threadId: "main" }, subagent: { status: "running" } }] };
const startedThread: Bot = {
  ...working, busy: true, turnStartedAt: at,
  tasks: [{ ...bot.tasks![0]!, busy: true, activity: "working", turnStartedAt: at, openedBy: { botId: "maus", name: "Dusk", kind: "work", threadId: "main", at } }],
};
const mainChat: Bot = { ...working, busy: true, turnStartedAt: at, tasks: [{ ...bot.tasks![0]!, busy: true, activity: "working", turnStartedAt: at }] };

function mountView(view: Bot, features: Record<string, boolean>) {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const state: AppState = {
    ...initialState, connected: true, selectedId: "maus", bots: [view],
    instances: [{ instanceId: "test", driverKind: "claude", displayName: "Claude", snapshot: { state: "available" } } as InstanceInfo],
    config: { features } as unknown as AppState["config"],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const value = { state, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot: view }) })));
  return { container, unmount: () => { root.unmount(); container.remove(); } };
}

const callState = (container: HTMLElement, id: string) => transcript(container).querySelector(`[data-call-id="${id}"]`)?.getAttribute("data-state");
const turnHead = (container: HTMLElement) => transcript(container).querySelector<HTMLButtonElement>("[data-advanced-turn] .adv-turn-head");

describe("a native subagent's view with tool calls shown and steps in threads off", () => {
  it("lists its calls open as they run, the newest still running, under a live Working line, though its own thread runs no turn", () => {
    const { container, unmount } = mountView(subagent, { showToolCalls: true, advancedMode: true, threadSteps: false });
    try {
      const head = turnHead(container)!;
      expect(head.getAttribute("aria-expanded")).toBe("true");
      expect(head.textContent).toMatch(/^Working for/);
      expect(rows(container)).toEqual(["brief", "ls-1", "ls-2"]);
      expect(callState(container, "ls-1")).toBe("done");
      expect(callState(container, "ls-2"), "the call still running reads as running, not as one that left no result").toBe("running");
    } finally { unmount(); }
  });
});

describe("steps in threads and subagents with tool calls off", () => {
  it.each([["a running subagent's view", subagent], ["a thread a bot started", startedThread]])("%s lists its calls live under a Working line", (_, view) => {
    const { container, unmount } = mountView(view, {});
    try {
      expect(turnHead(container)?.textContent).toMatch(/^Working for/);
      expect(rows(container)).toEqual(["brief", "ls-1", "ls-2"]);
      expect(callState(container, "ls-1")).toBe("done");
      expect(callState(container, "ls-2")).toBe("running");
    } finally { unmount(); }
  });

  it("leaves a job chosen as the bot's main chat without steps", () => {
    const { container, unmount } = mountView({ ...startedThread, mainThreadId: startedThread.threadId }, {});
    try {
      expect(turnHead(container)).toBeNull();
      expect(rows(container)).not.toContain("ls-1");
      expect(callState(container, "ls-2")).toBeUndefined();
    } finally { unmount(); }
  });

  it("leaves the bot's main chat without steps", () => {
    const { container, unmount } = mountView(mainChat, {});
    try {
      expect(turnHead(container)).toBeNull();
      expect(rows(container)).not.toContain("ls-1");
      expect(callState(container, "ls-2")).toBeUndefined();
    } finally { unmount(); }
  });

  it.each([["a running subagent's view", subagent], ["a thread a bot started", startedThread]])("%s shows none once the setting is off", (_, view) => {
    const { container, unmount } = mountView(view, { threadSteps: false });
    try {
      expect(turnHead(container)).toBeNull();
      expect(rows(container)).not.toContain("ls-1");
      expect(callState(container, "ls-2")).toBeUndefined();
    } finally { unmount(); }
  });
});
