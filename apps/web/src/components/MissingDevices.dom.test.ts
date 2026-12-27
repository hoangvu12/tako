// @vitest-environment happy-dom
import { act, createElement, type ComponentProps, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale, t } from "@/lib/i18n";
import type { Routine } from "@/lib/routines";
import { RoutinesSheet } from "@/mobile/sheets/RoutinesSheet";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type AppState, type Bot } from "@/state/store";
import { SearchSheet } from "@/mobile/sheets/SearchSheet";
import { CommandPalette, openCommandPalette } from "./CommandPalette";
import { SearchResults } from "./SearchResults";
import { UsageSection } from "./UsageSection";
import { BotRoutines } from "./routines/BotRoutines";
import { OnBotDevice } from "./OnBotDevice";
import { StoragePane } from "./storage/StoragePane";
import { BatteryCard } from "./usage/BatteryCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const LAPTOP = { id: "laptop-c", name: "laptop-c" };
const SAYS_SO = "laptop-c can't be reached, so this may be incomplete.";
const juniper: Bot = { id: "juniper", threadId: "thread", name: "Juniper", title: "", description: "", color: "green", device: LAPTOP, deviceOffline: false,
  modelSelection: { instanceId: "x", model: "x" }, notifications: true, unread: false, messages: [] };
const atlas: Bot = { ...juniper, id: "atlas", threadId: "atlas-thread", name: "Atlas", device: undefined, deviceOffline: undefined };
const routine = { id: "r1", name: "Morning summary", prompt: "Summarize", target: "bot", botId: juniper.id, runOn: "here", enabled: true, durationMinutes: 30, createdAt: 1, updatedAt: 1,
  schedule: { type: "daily", time: "09:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }, nextRunAt: Date.now() + 3_600_000 } as Routine;

let root: Root | undefined;
let answers: Record<string, unknown>;
let asked: string[];
beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  answers = {
    "GET /api/devices": { devices: [] },
    "GET /api/waits": { waits: [] },
    "GET /api/routines/r1/forecast": { runsPerWeek: 7, perRunUsd: null, weekUsd: null, shareOfWeek: null, warnings: [], spentUsd: 0, usage: { week: { runs: 0, usd: 0, tokens: 0 }, month: { runs: 0, usd: 0, tokens: 0 } } },
  };
  asked = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const ask = `${init?.method ?? "GET"} ${String(input)}`;
    asked.push(ask);
    const answer = answers[ask] ?? answers[ask.split("?")[0]!];
    return answer instanceof Response ? answer : new Response(JSON.stringify(answer ?? {}));
  }));
});
afterEach(() => { act(() => root?.unmount()); root = undefined; vi.unstubAllGlobals(); document.body.innerHTML = ""; });

const settle = (ms = 0) => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, ms)); });
async function show(screen: ReactElement, state: Partial<AppState> = {}) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  return rerender(screen, state);
}
async function rerender(screen: ReactElement, state: Partial<AppState> = {}) {
  const value = { state: { ...initialState, connected: true, bots: [atlas, juniper], routinesLoadState: "ready" as const, ...state },
    dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root!.render(createElement(BotEditorStore, { value, children: screen })));
  await settle();
  return () => document.body.textContent ?? "";
}
const phoneRoutines = (botId?: string) => createElement(RoutinesSheet, { sheet: { kind: "routines", ...(botId ? { botId } : {}) }, open: true, onClose() {}, onOpenChat() {}, onOpenSheet() {} } as unknown as Parameters<typeof RoutinesSheet>[0]);
const button = (name: string | RegExp) => [...document.querySelectorAll("button")].find((one) => (typeof name === "string" ? one.textContent?.trim() === name || one.getAttribute("aria-label") === name : name.test(one.textContent ?? "")))!;

describe("the routines of a bot whose device can't be reached", () => {
  const EMPTY = { panel: "on a schedule, or when something happens in an app", phone: "No routines yet" };

  it.each<[string, ReactElement, string]>([["the panel", createElement(BotRoutines, { bot: juniper }), EMPTY.panel], ["the phone", phoneRoutines(juniper.id), EMPTY.phone]])("in %s, names the device and never says there are none", async (_where, screen, empty) => {
    const text = await show(screen, { routinesMissing: [LAPTOP] });
    expect(text()).toContain(SAYS_SO);
    expect(text()).not.toContain(empty);
  });

  it.each<[string, ReactElement, string]>([["the panel", createElement(BotRoutines, { bot: juniper }), EMPTY.panel], ["the phone", phoneRoutines(juniper.id), EMPTY.phone]])("in %s, says there are none once that device answered", async (_where, screen, empty) => {
    const text = await show(screen);
    expect(text()).toContain(empty);
    expect(text()).not.toContain(SAYS_SO);
  });

  it("still lists the ones this app knows, above the line", async () => {
    const text = await show(createElement(BotRoutines, { bot: juniper }), { routines: [routine], routinesMissing: [LAPTOP] });
    expect(text().indexOf("Morning summary")).toBeGreaterThanOrEqual(0);
    expect(text().indexOf(SAYS_SO)).toBeGreaterThan(text().indexOf("Morning summary"));
  });

  it("on the phone, names a device that dropped after its list was read", async () => {
    const text = await show(phoneRoutines(), { routines: [routine], bots: [atlas, { ...juniper, deviceOffline: true }] });
    expect(text()).toContain("Morning summary");
    expect(text()).toContain(SAYS_SO);
  });

  it("leaves another bot's list alone", async () => {
    const text = await show(createElement(BotRoutines, { bot: atlas }), { routinesMissing: [LAPTOP] });
    expect(text()).toContain(EMPTY.panel);
    expect(text()).not.toContain(SAYS_SO);
  });

  it.each([[0, []], [1, [routine]]])("adds no second line in a panel whose offline line already names the device, with %i routines", async (_count, routines) => {
    const away = { ...juniper, deviceOffline: true };
    const text = await show(createElement(BotRoutines, { bot: away }), { bots: [away], routines, routinesMissing: [LAPTOP] });
    expect(text()).not.toContain(SAYS_SO);
    expect(text()).not.toContain(EMPTY.panel);
  });

  it("in the phone's list of every bot, lets the rows of an offline device be opened but not changed", async () => {
    const at = Date.now() + 3_600_000;
    answers["GET /api/waits"] = { waits: [{ id: "w1", botId: juniper.id, label: "Friday report", threadId: "thread", waitsFor: { kind: "time", at }, until: at }, { id: "w2", botId: atlas.id, label: "Evening note", threadId: "thread", waitsFor: { kind: "time", at }, until: at }] };
    await show(phoneRoutines(), { bots: [atlas, { ...juniper, deviceOffline: true }], routines: [routine, { ...routine, id: "r2", name: "Ledger check", botId: atlas.id }] });
    const usable = (name: string) => {
      const row = [...document.querySelectorAll("li")].find((one) => one.textContent!.includes(name))!;
      return [...row.querySelectorAll<HTMLButtonElement>("button, input")].filter((one) => !one.disabled && !one.closest("fieldset:disabled")).map((one) => one.getAttribute("aria-label") ?? one.textContent!);
    };
    for (const away of ["Morning summary", "Friday report"]) expect(usable(away)).toEqual([expect.stringContaining(away)]);
    expect(usable("Ledger check")).toContain("Enable Ledger check");
    expect(usable("Evening note")).toContain("Cancel Evening note");
  });

  it("in the panel, opens a routine of an offline device and leaves its switch off", async () => {
    const away = { ...juniper, deviceOffline: true };
    await show(createElement(OnBotDevice, { of: away, children: createElement(BotRoutines, { bot: away }) }), { bots: [away], routines: [routine] });
    const inFieldset = (one: Element) => one.closest("fieldset:disabled") !== null;
    expect(inFieldset(button(/Morning summary/))).toBe(false);
    expect(inFieldset(document.querySelector('[data-panel-routine] [role="switch"]')!)).toBe(true);
  });

  it("says why a change did not go through, in the server's words", async () => {
    const refusal = "laptop-c is offline. Nothing was changed.";
    answers["PATCH /api/routines/r1"] = new Response(JSON.stringify({ error: refusal }), { status: 503 });
    const text = await show(phoneRoutines(juniper.id), { routines: [routine] });
    await act(async () => button(/Morning summary/).click());
    await settle();
    await act(async () => button("Turn “Morning summary” on or off").click());
    await settle();
    expect(text()).toContain(refusal);
  });
});

it("search names the device it could not look through instead of finding nothing", async () => {
  answers["GET /api/search"] = { hits: [], missingDevices: [LAPTOP] };
  const text = await show(createElement(SearchResults, { query: "report", onLanded() {} }));
  await settle(80);
  expect(text()).toContain(SAYS_SO);
  expect(text()).not.toContain("No messages match");
});

async function type(value: string) {
  const field = document.querySelector<HTMLInputElement>("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle(80);
}

it.each<[string, ReactElement, () => void]>([
  ["the command palette", createElement(CommandPalette), openCommandPalette],
  ["the phone's search", createElement(SearchSheet, { sheet: { kind: "search" }, open: true, onClose() {}, onOpenChat() {}, onOpenSheet() {} } as unknown as ComponentProps<typeof SearchSheet>), () => {}],
])("%s names the device it could not look through instead of finding nothing", async (_where, screen, open) => {
  answers["GET /api/search"] = { hits: [], missingDevices: [LAPTOP] };
  const text = await show(screen);
  await act(async () => open());
  await type("zzqx");
  expect(text()).toContain(SAYS_SO);
  expect(text()).not.toMatch(/no results|nothing/i);
});

it("the storage list names the device whose folders it could not read", async () => {
  answers["GET /api/storage/bot-files"] = { folder: "/here", measuring: false, bots: [], missingDevices: [LAPTOP] };
  expect((await show(createElement(StoragePane)))()).toContain(SAYS_SO);
});

it("the detailed usage page names the device whose usage it could not read", async () => {
  const totals = { durationMs: 0, costUsd: null, tokens: 0, input: 0, cachedInput: 0, output: 0, steps: 0, tools: 0, errors: 0 };
  answers["GET /api/usage/traces"] = { from: "", to: "", totals, roots: [], missingDevices: [LAPTOP] };
  answers["GET /api/plan-usage"] = { providers: [] };
  answers["GET /api/usage"] = { groupBy: "bot", groups: [], total: totals };
  expect((await show(createElement(UsageSection)))()).toContain(SAYS_SO);
});

it("the battery shows one total, each device's part under it, and the device that is missing", async () => {
  const row = (bot: Bot, tokens: number) => ({ kind: "bot", id: bot.id, name: bot.name, usd: 0, tokens, share: tokens / 5000 });
  answers["GET /api/usage/battery"] = { from: "", to: "", basis: "tokens", totalUsd: 0, totalTokens: 5000, rows: [row(juniper, 3000), row(atlas, 2000)],
    devices: [{ id: "desk-a", name: "desk-a", usd: 0, tokens: 2000 }, { ...LAPTOP, usd: 0, tokens: 3000 }], missingDevices: [{ id: "server-a", name: "server-a" }] };
  const text = await show(createElement(BatteryCard, { version: 1 }));
  expect(text()).toMatch(/Total\s*5K.*desk-a\s*2K.*laptop-c\s*3K/i);
  expect(text()).toContain("server-a can't be reached");
});

describe("while the other devices are still asked", () => {
  const HOUR = 3_600_000;
  const DESK = { id: "desk-a", name: "desk-a" };
  let answerNow: (answer: unknown) => Promise<void>;
  function knownFirst(path: string, known: unknown) {
    answers[`GET ${path}?read=known`] = known;
    const now = new Promise<Response>((resolve) => { answerNow = async (answer) => { resolve(answer instanceof Response ? answer : new Response(JSON.stringify(answer))); await settle(); }; });
    const answered = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((input, init) => (String(input) === `${path}?read=now` ? now : answered(input, init))));
  }
  const inOrder = (text: string, ...parts: string[]) => parts.map((part) => text.indexOf(part)).every((at, nth, all) => at >= 0 && (nth === 0 || at > all[nth - 1]!));

  it("the bots' files show an older part as older, and clean up only what was just measured", async () => {
    const chat = (chatId: string, bytes: number) => ({ chatId, title: chatId, lastUsedAt: 1, contents: { bytes, items: [], otherCount: 0, otherBytes: 0 } });
    const files = (bot: Bot, device: typeof DESK, bytes: number, { partFrom, measuring }: { partFrom?: number; measuring?: true } = {}) => ({ botId: bot.id, name: bot.name, device, partFrom, ownFolder: null, chats: [{ ...chat(`${bot.name} chat`, bytes), measuring }] });
    const report = { folder: "/here", measuring: false, missingDevices: [] };
    const partFrom = Date.now() - 2 * HOUR;
    knownFirst("/api/storage/bot-files", { ...report, bots: [files(atlas, DESK, 4096, { measuring: true }), files(juniper, LAPTOP, 8192, { partFrom })], notAskedYet: [{ ...LAPTOP, partFrom }] });
    const text = await show(createElement(StoragePane));
    expect(text()).toContain("12 KBso far");
    expect(text()).toContain("2 hours ago · laptop-c");
    await act(async () => button(/Atlas/).click());
    expect(button("Clean up Atlas chat").disabled).toBe(true);
    await act(async () => button(/Juniper/).click());
    expect(button("Clean up Juniper chat").disabled).toBe(true);
    await answerNow({ ...report, bots: [files(juniper, LAPTOP, 1024 * 1024), files(atlas, DESK, 4096)] });
    expect(button("Clean up Juniper chat").disabled).toBe(false);
    expect(text()).toContain("on all your devices");
    expect(text()).not.toContain("ago");
    expect(inOrder(text(), "Atlas", "Juniper")).toBe(true);
  });

  it("the battery keeps a silent device's older part, says from when, and says it can't be reached", async () => {
    const row = (bot: Bot, tokens: number) => ({ kind: "bot", id: bot.id, name: bot.name, usd: 0, tokens, share: tokens / 5000 });
    const partFrom = Date.now() - HOUR;
    const report = { from: "", to: "", basis: "tokens", totalUsd: 0, totalTokens: 5000, rows: [row(juniper, 3000), row(atlas, 2000)],
      devices: [{ ...DESK, usd: 0, tokens: 2000 }, { ...LAPTOP, usd: 0, tokens: 3000 }] };
    const server = { id: "server-a", name: "server-a" };
    knownFirst("/api/usage/battery", { ...report, missingDevices: [], notAskedYet: [{ ...LAPTOP, partFrom }, server] });
    const text = await show(createElement(BatteryCard, { version: 1 }));
    expect(text()).toMatch(/Checking….*Total\s*5K.*desk-a\s*2K.*laptop-c\s*3K · 1 hour ago.*server-a\s*Checking…/i);
    await answerNow({ ...report, missingDevices: [{ ...LAPTOP, partFrom }, server] });
    expect(text()).toContain("laptop-c and server-a can't be reached");
    expect(text()).toMatch(/laptop-c\s*3K · 1 hour ago.*server-a\s*-/i);
    expect(text()).not.toContain("Checking…");
  });

  const nothingYet = { "/api/storage/bot-files": { folder: "/here", measuring: false, bots: [] }, "/api/usage/battery": { from: "", to: "", basis: "tokens", totalUsd: 0, totalTokens: 0, rows: [] } };
  it.each<[string, keyof typeof nothingYet, ReactElement, string]>([
    ["the bots' files", "/api/storage/bot-files", createElement(StoragePane), "Couldn't measure"],
    ["the battery", "/api/usage/battery", createElement(BatteryCard, { version: 1 }), "Couldn't"],
  ])("%s stop checking when the question fails", async (_what, path, screen, failure) => {
    knownFirst(path, { ...nothingYet[path], missingDevices: [], notAskedYet: [LAPTOP] });
    const text = await show(screen);
    expect(text()).toContain("Checking…");
    await answerNow(new Response(JSON.stringify({ error: "down" }), { status: 400 }));
    expect(text()).toContain(failure);
    expect(text()).not.toContain("Checking…");
    expect(button("Try again")).toBeTruthy();
  });

  it("the bots' files say so when nothing is left of what was there last time", async () => {
    const files = { botId: atlas.id, name: atlas.name, ownFolder: null, chats: [] };
    answers["GET /api/storage/bot-files"] = { ...nothingYet["/api/storage/bot-files"], bots: [files] };
    await show(createElement(StoragePane));
    act(() => root!.unmount());
    knownFirst("/api/storage/bot-files", { ...nothingYet["/api/storage/bot-files"], missingDevices: [], notAskedYet: [LAPTOP] });
    const text = await show(createElement(StoragePane));
    expect(document.querySelectorAll("[data-held-place]")).toHaveLength(1);
    await answerNow({ ...nothingYet["/api/storage/bot-files"], missingDevices: [] });
    expect(document.querySelectorAll("[data-held-place]")).toHaveLength(0);
    expect(text()).toContain(t("storage.empty.title"));
  });

  it("the battery shows an answer that comes after it was asked again", async () => {
    const battery = nothingYet["/api/usage/battery"];
    knownFirst("/api/usage/battery", { ...battery, missingDevices: [], notAskedYet: [LAPTOP] });
    const text = await show(createElement(BatteryCard, { version: 1 }));
    const firstAnswer = answerNow;
    knownFirst("/api/usage/battery", { ...battery, missingDevices: [], notAskedYet: [LAPTOP] });
    await rerender(createElement(BatteryCard, { version: 2 }));
    await firstAnswer({ ...battery, missingDevices: [LAPTOP] });
    expect(text()).toContain("laptop-c can't be reached");
    expect(text()).not.toContain("Checking…");
  });
});

it("deletes a leftover chat folder on the device that holds it", async () => {
  const chat = { chatId: "old", title: "Old chat", lastUsedAt: 1, contents: { bytes: 4096, items: [], otherCount: 0, otherBytes: 0 } };
  answers["GET /api/storage/bot-files"] = { folder: "/here", measuring: false, bots: [{ botId: juniper.id, name: "Juniper", device: LAPTOP, ownFolder: null, chats: [chat] }] };
  const text = await show(createElement(StoragePane));
  expect(text()).toContain("Lives on laptop-c");
  await act(async () => button(/Juniper/).click());
  await settle();
  await act(async () => button("Clean up Old chat").click());
  await settle();
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button, [role=dialog] button")].at(-1)!.click());
  await settle();
  expect(asked.filter((ask) => ask.startsWith("DELETE"))).toEqual(["DELETE /api/storage/bot-files/juniper/old?onDevice=laptop-c"]);
});
