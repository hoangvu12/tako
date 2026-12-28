// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { TraceDetail } from "../../../../../../packages/shared/usage-trace";
import { BotEditorStore, initialState } from "@/state/store";
import { TraceWaterfall } from "./TraceWaterfall";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });

const totals = { durationMs: 10, costUsd: null, tokens: 0, input: 0, cachedInput: 0, output: 0, steps: 0, tools: 1, errors: 0 };
const detail: TraceDetail = {
  root: { ...totals, id: "r", title: "Plan my week", source: "person", startedAt: 1, endedAt: 11, running: false, timed: true, bots: [], usageStatus: "complete" },
  turns: [{
    kind: "turn", id: "t", threadId: "th", botId: "ada", botName: "Ada", model: "m", driverKind: "codex", startedAt: 1, endedAt: 11, timed: true, status: "ok", costUsd: null,
    tokens: { input: 0, cachedInput: 0, output: 0 }, usageStatus: "complete",
    children: [{ kind: "tool", id: "c", name: "GCAL_LIST_EVENTS", icon: "app", app: "gcal", startedAt: 2, endedAt: 5, status: "ok", timedBy: "tako" }],
  }],
};
const value = { state: initialState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };

it("names apps again in the next trace after the list of apps failed once", async () => {
  const listing = { id: "gcal", label: "Google Calendar", about: "", categories: [], ways: [], actions: 1, logo: "https://logos.example/google-calendar.png" };
  let isDown = true, asked = 0;
  vi.stubGlobal("fetch", async () => {
    asked += 1;
    return isDown ? new Response("{}", { status: 500 }) : new Response(JSON.stringify([listing]), { headers: { "content-type": "application/json" } });
  });
  const open = (key: string) => act(async () => root.render(createElement(BotEditorStore, { key, value, children: createElement(TraceWaterfall, { detail, now: 20 }) })));
  await open("first");
  await see(() => expect(asked).toBe(1));
  expect(host.textContent).toContain("Gcal");
  expect(host.querySelector("img")).toBeNull();
  isDown = false;
  await open("second");
  await see(() => expect(host.textContent).toContain("Google Calendar"));
  expect(host.querySelector("img")?.src).toBe(listing.logo);
});
