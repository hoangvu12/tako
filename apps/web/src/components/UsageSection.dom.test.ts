// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState } from "@/state/store";
import { UsageSection } from "./UsageSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const totals = { durationMs: 0, costUsd: null, tokens: 0, input: 0, cachedInput: 0, output: 0, steps: 0, tools: 0, errors: 0 };
const run = { id: "run-1", title: "Morning summary", source: "chat", bots: [], startedAt: 1, timed: true, ...totals };
let root: Root;
let moreFails = false;
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const text = () => document.body.textContent ?? "";

beforeEach(async () => {
  setLocale("en");
  moreFails = false;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => {
    const path = String(input);
    if (path.startsWith("/api/usage/traces")) {
      return moreFails ? new Response(JSON.stringify({ error: "The usage log is busy." }), { status: 500 })
        : new Response(JSON.stringify({ from: "", to: "", totals, roots: [run], next: 7 }));
    }
    if (path.startsWith("/api/usage")) return new Response(JSON.stringify({ groupBy: "bot", groups: [], total: totals }));
    return new Response(JSON.stringify({ devices: [], providers: [] }));
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const value = { state: { ...initialState, connected: true }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(UsageSection) })));
  await settle();
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

it("drops the error of an older period's Show more once another period is chosen", async () => {
  moreFails = true;
  await act(async () => { [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Show more")!.click(); });
  await settle();
  expect(text()).toContain("The usage log is busy.");
  moreFails = false;
  await act(async () => { document.querySelector<HTMLButtonElement>("[role=combobox]")!.click(); });
  await act(async () => { document.querySelector<HTMLElement>("[role=option][aria-selected=false]")!.click(); });
  await settle();
  expect(text()).toContain("Morning summary");
  expect(text()).not.toContain("The usage log is busy.");
});
