// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot, InstanceInfo, Message } from "@/state/store";

const { ChatView } = await import("./ChatView");
const { BotEditorStore, formatTime, initialState } = await import("@/state/store");

const OTTO = { botId: "otto", name: "Otto" };
let seq = 0;
const row = (more: Partial<Message>): Message => ({ id: `row-${++seq}`, role: "bot", kind: "text", at: Date.UTC(2026, 11, 23, 12) + seq * 1000, ...more });
const said = (text: string) => row({ text, turnTerminal: true });
const result = (title: string, threadId: string, word: "finished" | "failed", body: string) =>
  row({ role: "user", peerAsk: OTTO, text: `#${title} ${word} [thread id: ${threadId}]:\n\n${body}` });
const subagentLine = (title: string, threadId: string, state: "finished" | "failed") =>
  row({ kind: "activity", opened: { botId: "otto", threadId, title, state } });

let root: Root;
let screen: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ devices: [] }), { headers: { "content-type": "application/json" } }));
  screen = document.createElement("div");
  document.body.append(screen);
  root = createRoot(screen);
});
afterEach(() => {
  root.unmount();
  screen.remove();
  vi.unstubAllGlobals();
});

function linesOf(messages: Message[]): string[] {
  const bot: Bot = {
    id: "otto", name: "Otto", threadId: "otto-chat", mainThreadId: "otto-chat", title: "", description: "", notifications: true, color: "orange", unread: false,
    modelSelection: { instanceId: "fake", model: "fake" }, tasks: [{ threadId: "otto-chat", title: "Otto", createdAt: 1 }], messages, transcriptLoaded: true,
  };
  const state: AppState = {
    ...initialState, hydrated: true, connected: true, selectedId: "otto", bots: [bot],
    instances: [{ instanceId: "fake", driverKind: "codex", displayName: "Fake", snapshot: { state: "available" }, models: { options: [] } } as unknown as InstanceInfo],
    config: { features: {} } as AppState["config"],
  };
  const value = { state, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) })));
  return [...screen.querySelectorAll("[data-event-line]")].map((line) => line.textContent ?? "");
}

describe("a subagent's result in the chat that opened it", () => {
  it("is said once, by the subagent's own line", () => {
    const lines = linesOf([
      subagentLine("Label inboxes", "sub-1", "finished"), subagentLine("Sort the receipts", "sub-2", "failed"), said("Both are back."),
      result("Label inboxes", "sub-1", "finished", "All 40 are labelled."), result("Sort the receipts", "sub-2", "failed", "The folder is empty."), said("One worked."),
    ]);
    expect(lines).toEqual(["Label inboxes finished", "Sort the receipts couldn't finish"]);
    expect(screen.textContent).not.toContain("thread id");
  });

  it("keeps its own line in a chat that has no line of that subagent", () => {
    expect(linesOf([said("Started."), result("Label inboxes", "sub-1", "finished", "All 40 are labelled."), said("Done.")])).toEqual(["Label inboxes finished"]);
  });
});

describe("a reply after a long stretch of hidden work", () => {
  const start = Date.UTC(2026, 11, 23, 12);
  const minutes = (n: number) => start + n * 60_000;
  const step = (at: number) => row({ at, kind: "activity", tool: { name: "Bash: pnpm test", ok: true } });
  const stampsAt = (at: number) => [...screen.querySelectorAll("div")].filter((one) => !one.children.length && one.textContent!.endsWith(formatTime(at))).length;

  it("has its time above it, though the steps in between are not shown", () => {
    linesOf([row({ at: start, text: "On it." }), step(minutes(10)), step(minutes(20)), row({ at: minutes(21), text: "Done.", turnTerminal: true })]);
    expect(stampsAt(minutes(21))).toBe(1);
  });

  it("has none after a short one", () => {
    linesOf([row({ at: start, text: "On it." }), step(minutes(2)), row({ at: minutes(4), text: "Done.", turnTerminal: true })]);
    expect(stampsAt(minutes(4))).toBe(0);
  });

  it("counts from the line you see, not from a later one folded into it", () => {
    const opened = (at: number, n: number) => row({ at, kind: "activity", opened: { botId: "otto", threadId: `sub-${n}`, title: `Part ${n}`, state: "finished" } });
    const lines = linesOf([row({ at: start, text: "On it." }), opened(minutes(1), 1), opened(minutes(18), 2), row({ at: minutes(19), text: "Both are back.", turnTerminal: true })]);
    expect(lines).toHaveLength(1);
    expect(stampsAt(minutes(19))).toBe(1);
  });

  it("counts past a notice that only the card above the message box shows", () => {
    const signedOut = row({ at: minutes(14), kind: "activity", tool: { name: "notice: Claude is signed out on this computer.", ok: true, setup: true } });
    linesOf([row({ at: start, text: "On it." }), signedOut, row({ at: minutes(16), text: "Done.", turnTerminal: true })]);
    expect(stampsAt(minutes(16))).toBe(1);
  });

  it("dates the first message you see, whether or not hidden steps come before it", () => {
    linesOf([step(start), step(minutes(1)), row({ at: minutes(2), text: "Done.", turnTerminal: true })]);
    expect(stampsAt(minutes(2))).toBe(1);
  });
});

describe("a notice about an AI that is signed out", () => {
  it("is left to the card above the message box, while other notices stay lines", () => {
    const lines = linesOf([
      said("Hello."),
      row({ kind: "activity", tool: { name: "notice: Claude is signed out on this computer.", ok: true, setup: true } }),
      row({ kind: "activity", tool: { name: "notice: The reply was cut short.", ok: true } }),
      said("Here is the rest."),
    ]);
    expect(lines).toEqual(["The reply was cut short."]);
  });
});

describe("an approval nobody answered in time", () => {
  it("stays in the chat as a bar that says it expired and what was asked", () => {
    const expired = row({ kind: "options", card: { title: "Approval needed", subtitle: "pnpm publish", options: ["Allow", "Deny"], requestId: "ask-1", tool: "Bash", answered: "deny", dismissed: true, expired: true } });
    linesOf([said("Publishing needs your OK."), expired]);
    expect(screen.textContent).toContain("Expired, not done · pnpm publish");
  });
});
