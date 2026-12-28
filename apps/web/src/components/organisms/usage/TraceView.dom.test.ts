// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { BotEditorStore, initialState } from "@/state/store";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { TraceDetail } from "../../../../../../packages/shared/usage-trace";
import { holdEveryRequest, type Asked } from "@/components/organisms/skills/testing/skills-screen";
import { TraceView } from "./TraceView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const store = { state: initialState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
const turn = (startedAt: number): TraceDetail["turns"][number] => ({
  kind: "turn", id: "t", threadId: "th", botId: "nova", botName: "Nova", model: "m", driverKind: "codex", startedAt, timed: true, running: true, status: "ok", costUsd: null,
  tokens: { input: 0, cachedInput: 0, output: 0 }, usageStatus: "complete", children: [],
});
const run = (title: string, running: boolean, turns: TraceDetail["turns"] = []): TraceDetail => ({
  root: { id: "r", title, source: "person", startedAt: 1, endedAt: 11, running, timed: true, bots: [], usageStatus: "complete",
    durationMs: 10, costUsd: null, tokens: 0, input: 0, cachedInput: 0, output: 0, steps: 0, tools: 0, errors: 0 },
  turns,
});

let root: Root, asked: Asked[];
beforeEach(() => {
  vi.useFakeTimers();
  forgetAnswers();
  asked = holdEveryRequest();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const reply = async (body: object, status = 200) => { asked.at(-1)!.reply(body, status); await pass(0); };
const show = (views: number) => act(async () => root.render(createElement(BotEditorStore, { value: store, children: Array.from({ length: views }, (_, nth) => createElement(TraceView, { key: nth, id: "r" })) })));
const text = () => document.body.textContent!;

it("asks about a run each second while it is under way, one question at a time, and stops when it ends", async () => {
  await show(1);
  await reply(run("Plan my week", true));
  expect(text()).toContain("Live");
  await pass(1_000);
  expect(asked).toHaveLength(2);
  await pass(5_000);
  expect(asked).toHaveLength(2);
  await reply(run("Plan my week", false));
  expect(text()).not.toContain("Live");
  await pass(10_000);
  expect(asked).toHaveLength(2);
});

it("asks once a second for two views of the same run, until the last of them closes", async () => {
  await show(2);
  await reply(run("Plan my week", true));
  await pass(1_000);
  expect(asked).toHaveLength(2);
  await reply(run("Plan my week", true));
  await show(1);
  await pass(1_000);
  expect(asked).toHaveLength(3);
  await reply(run("Plan my week", true));
  await show(0);
  await pass(10_000);
  expect(asked).toHaveLength(3);
});

it("asks nothing while the window is hidden, and goes on once it shows", async () => {
  await show(1);
  await reply(run("Plan my week", true));
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  await pass(10_000);
  expect(asked).toHaveLength(1);
  visibility.mockReturnValue("visible");
  await pass(1_000);
  expect(asked).toHaveLength(2);
});

it("keeps the run up when a question fails, says so, and asks again", async () => {
  await show(1);
  await reply(run("Plan my week", true));
  await pass(1_000);
  await reply({ error: "down" }, 500);
  expect(text()).toContain("Plan my week");
  expect(text()).toContain("Couldn't refresh");
  await pass(1_000);
  await reply(run("Plan my month", true));
  expect(text()).toContain("Plan my month");
  expect(text()).not.toContain("Couldn't refresh");
});

it("times a turn that started since the last question", async () => {
  await show(1);
  await reply(run("Plan my week", true));
  await pass(1_400);
  await reply(run("Plan my week", true, [turn(Date.now())]));
  expect(document.querySelector('[role="treeitem"]')!.textContent).toContain("0ms");
});

it("says so when a run under way is no longer known", async () => {
  await show(1);
  await reply(run("Plan my week", true));
  await pass(1_000);
  await reply({ error: "no such trace" }, 404);
  expect(text()).toContain("There's no trace for this turn");
  expect(text()).not.toContain("Live");
});

it("opened again, shows what it knew at once and asks only about a run that was still under way", async () => {
  await show(1);
  await reply(run("Plan my week", true));
  await show(0);
  await pass(5_000);
  await show(1);
  expect(text()).toContain("Plan my week");
  expect(asked).toHaveLength(2);
  await reply(run("Plan my week", false));
  await show(0);
  await pass(5_000);
  await show(1);
  expect(text()).toContain("Plan my week");
  expect(asked).toHaveLength(2);
});

it.each([
  [404, "There's no trace for this turn", false],
  [500, "Couldn't load this trace", true],
])("says why a run did not load (%i), and offers to try again only where that can help", async (status, words, offersRetry) => {
  await show(1);
  await reply({ error: "no such trace" }, status);
  expect(text()).toContain(words);
  expect(text().includes("Try again")).toBe(offersRetry);
});
