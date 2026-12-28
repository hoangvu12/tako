// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState } from "@/state/store";
import { UsageSection } from "./UsageSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const totals = { durationMs: 0, costUsd: null, tokens: 0, input: 0, cachedInput: 0, output: 0, steps: 0, tools: 0, errors: 0 };
const run = { id: "run-1", title: "Morning summary", source: "chat", bots: [], startedAt: 1, timed: true, ...totals };
let root: Root;
let moreFails = false;
let held: Array<(answer: Response) => void> | null = null;
const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent === label)!;
const pickAnotherPeriod = async () => {
  await act(async () => { document.querySelector<HTMLButtonElement>("[role=combobox]")!.click(); });
  await act(async () => { document.querySelector<HTMLElement>("[role=option][aria-selected=false]")!.click(); });
  await see(() => expect(text()).toContain("Morning summary"));
};
const text = () => document.body.textContent ?? "";

beforeEach(async () => {
  setLocale("en");
  forgetAnswers();
  moreFails = false;
  held = null;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => {
    const path = String(input);
    if (path.includes("offset=7") && held) return new Promise((resolve) => { held!.push(resolve); });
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
  await see(() => expect(button("Show more")).toBeDefined());
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

it("drops the error of an older period's Show more once another period is chosen", async () => {
  moreFails = true;
  await act(async () => { button("Show more").click(); });
  await see(() => expect(text()).toContain("The usage log is busy."));
  moreFails = false;
  await pickAnotherPeriod();
  expect(text()).not.toContain("The usage log is busy.");
});

it("shows no error of an older period's Show more that fails after another period was chosen", async () => {
  held = [];
  const showMore = async (asked: number) => {
    await act(async () => { button("Show more").click(); });
    await see(() => expect(held).toHaveLength(asked));
  };
  await showMore(1);
  await pickAnotherPeriod();
  await showMore(2);
  await act(async () => { held![0]!(new Response(JSON.stringify({ error: "The usage log is busy." }), { status: 500 })); });
  await act(async () => { held![1]!(new Response(JSON.stringify({ from: "", to: "", totals, roots: [{ ...run, id: "run-2", title: "Evening summary" }] }))); });
  await see(() => expect(text()).toContain("Evening summary"));
  expect(text()).not.toContain("The usage log is busy.");
});
