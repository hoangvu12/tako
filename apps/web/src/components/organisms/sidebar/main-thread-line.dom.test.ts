// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { initialState, reducer, type Action, type AppState, type Bot, type Message } from "@/state/store";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { useMainThreadLine } from "./main-thread-line";

const awayFromMain = (changedAt: number) => ({
  id: "nova", threadId: "side", mainThreadId: "main", name: "Nova", color: "blue", messages: [],
  tasks: [{ threadId: "main", title: "Main", createdAt: 1, updatedAt: changedAt }, { threadId: "side", title: "Side", createdAt: 2 }],
}) as unknown as Bot;

let asked: string[];
let line: string;
let host: HTMLElement;
let root: Root;
const Line = ({ bot }: { bot: Bot }) => useMainThreadLine(bot, true, []);
const show = (bot: Bot | null) => flushSync(() => root.render(bot && createElement(Line, { bot })));
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

beforeEach(() => {
  forgetAnswers();
  asked = [];
  line = "The list is ready.";
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return new Response(JSON.stringify({ messages: [{ id: "m1", role: "bot", kind: "text", text: line, at: 1 }], activeLeafId: null }), { status: 200, headers: { "content-type": "application/json" } });
  });
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  vi.unstubAllGlobals();
});

it("shows the main chat's last line at once the second time, and asks again only when that chat went on", async () => {
  show(awayFromMain(1));
  await settle();
  expect(host.textContent).toBe("The list is ready.");
  expect(asked).toHaveLength(1);

  show(null);
  show(awayFromMain(1));
  expect(host.textContent).toBe("The list is ready.");
  await settle();
  expect(asked).toHaveLength(1);

  line = "Two things were added.";
  show(awayFromMain(2));
  expect(host.textContent).toBe("The list is ready.");
  await settle();
  expect(host.textContent).toBe("Two things were added.");
  expect(asked).toHaveLength(2);
});

it("asks once when a turn starts and once when it ends, however often its answer grows", async () => {
  let state: AppState = { ...initialState, hydrated: true, bots: [awayFromMain(1)] };
  const after = async (...actions: Action[]) => {
    for (const action of actions) state = reducer(state, action);
    show(state.bots[0]!);
    await settle();
  };
  const working = (busy: boolean): Action => ({
    type: "botPatched",
    bot: { ...awayFromMain(1), tasks: awayFromMain(1).tasks!.map((task) => (task.threadId === "main" ? { ...task, busy, ...(busy ? { activity: "working", turnStartedAt: 5 } : {}) } : task)) },
  } as Action);
  const answer = (text: string, extra: Partial<Message> = {}): Message => ({ id: "m2", role: "bot", kind: "text", text, at: 6, turnId: "turn", ...extra });
  await after();
  expect(asked).toHaveLength(1);

  line = "One";
  await after(working(true));
  await after({ type: "messageAdded", threadId: "main", message: answer(line) });
  for (let grown = 0; grown < 20; grown++) {
    line += " more";
    await after({ type: "messagePatched", threadId: "main", message: answer(line) });
  }
  expect(asked).toHaveLength(2);

  line = "All twenty are in.";
  await after({ type: "messagePatched", threadId: "main", message: answer(line, { turnTerminal: true, turnCompletedAt: 9 }) }, working(false));
  expect(host.textContent).toBe("All twenty are in.");
  expect(asked).toHaveLength(3);
});
