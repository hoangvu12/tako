// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { publishLiveFrame, publishMissedFrames, type PageFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type AppState, type Bot } from "@/state/store";
import type { DesignSummary } from "../../../../../../packages/shared/design/design";
import { DesignsTab } from "./DesignsTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const nova = { id: "nova", threadId: "main", name: "Nova", color: "blue", messages: [], tasks: [] } as unknown as Bot;
const design = (id: string, name: string, revision = 1): DesignSummary => ({ id, name, revision, updatedAt: Date.now() - 60_000 + revision, screens: 1 });
const LIST = "GET /api/bots/nova/designs";

let designs: DesignSummary[];
let asked: string[];
let fails: boolean;
let held: Promise<void> | null;
let root: Root;

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  designs = [design("ferry", "Ferry timetable"), design("trips", "Weekend trips")];
  asked = [];
  fails = false;
  held = null;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET", path = new URL(String(input), "http://app").pathname;
    asked.push(`${method} ${path}`);
    const id = path.split("/designs/")[1], answers = structuredClone(designs);
    await held;
    if (fails) return new Response(JSON.stringify({ error: "The disk is full." }), { status: 500 });
    if (!id) return new Response(JSON.stringify({ designs: answers }));
    if (method === "DELETE") designs = designs.filter((one) => one.id !== id);
    else designs = designs.map((one) => (one.id === id ? { ...one, ...JSON.parse(String(init!.body)), revision: one.revision + 1 } : one));
    return new Response(JSON.stringify(designs.find((one) => one.id === id) ?? {}));
  });
});
afterEach(async () => {
  await close();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
const open = async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const state: AppState = { ...initialState, hydrated: true, connected: true, bots: [nova] };
  const value = { state, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(DesignsTab, { bot: nova }) })));
};
const close = () => act(async () => root.unmount());
const names = () => [...document.querySelectorAll("[data-design] [data-tip-clipped]")].map((one) => one.textContent);
const tell = (frame: PageFrame) => act(async () => { publishLiveFrame(frame); });
const hold = () => {
  let release = () => {};
  held = new Promise((done) => { release = () => { held = null; done(); }; });
  return release;
};

it("shows the designs at once when opened again, and asks nothing", async () => {
  await open();
  await settle();
  expect(names()).toEqual(["Ferry timetable", "Weekend trips"]);
  await close();
  await open();
  expect(names()).toEqual(["Ferry timetable", "Weekend trips"]);
  await settle();
  expect(asked).toEqual([LIST]);
});

it("follows a bot at work, a new design and a deleted one without asking, also while the tab is closed", async () => {
  await open();
  await settle();
  for (let revision = 2; revision < 12; revision++) await tell({ kind: "design.changed", botId: "nova", design: design("trips", `Weekend trips ${revision}`, revision) });
  expect(names()).toEqual(["Weekend trips 11", "Ferry timetable"]);
  await close();
  await tell({ kind: "design.changed", botId: "nova", design: design("menu", "Menu", 20) });
  await tell({ kind: "design.deleted", botId: "nova", designId: "ferry" });
  await tell({ kind: "design.changed", botId: "quill", design: design("other", "Another bot's", 30) });
  await open();
  expect(names()).toEqual(["Menu", "Weekend trips 11"]);
  await settle();
  expect(asked).toEqual([LIST]);
});

it("keeps what happened while the first list was on its way", async () => {
  const release = hold();
  await open();
  await tell({ kind: "design.changed", botId: "nova", design: design("menu", "Menu", 20) });
  await tell({ kind: "design.deleted", botId: "nova", designId: "ferry" });
  release();
  await settle();
  expect(names()).toEqual(["Menu", "Weekend trips"]);
  expect(asked).toEqual([LIST]);
});

it("asks again after missed events with the list still up, and keeps it when that fails", async () => {
  await open();
  await settle();
  designs = [design("menu", "Menu")];
  await act(async () => publishMissedFrames());
  expect(names()).toEqual(["Ferry timetable", "Weekend trips"]);
  await vi.waitFor(() => expect(names()).toEqual(["Menu"]));
  fails = true;
  await act(async () => publishMissedFrames());
  await settle();
  expect(names()).toEqual(["Menu"]);
  expect(asked).toHaveLength(3);
});

it("says why when the first list can't be read, and Try again reads it", async () => {
  fails = true;
  await open();
  await settle();
  expect(document.body.textContent).toContain("The disk is full.");
  fails = false;
  await act(async () => [...document.querySelectorAll("button")].find((one) => one.textContent === "Try again")!.click());
  await settle();
  expect(names()).toEqual(["Ferry timetable", "Weekend trips"]);
});

it("does not ask again for a list that can't be read because another bot draws", async () => {
  fails = true;
  await open();
  await settle();
  await tell({ kind: "design.changed", botId: "quill", design: design("other", "Another bot's") });
  await settle();
  expect(asked).toEqual([LIST]);
});

it("asks again when opened after it was left while asking, when a design went meanwhile", async () => {
  await open();
  await settle();
  const release = hold();
  await act(async () => publishMissedFrames());
  await settle();
  designs = designs.filter(({ id }) => id !== "ferry");
  await tell({ kind: "design.deleted", botId: "nova", designId: "ferry" });
  await close();
  release();
  await settle();
  await open();
  await vi.waitFor(() => expect(names()).toEqual(["Weekend trips"]));
});

it("reads a list that failed again when the bot draws or the tab is opened again", async () => {
  fails = true;
  await open();
  await settle();
  await close();
  await open();
  await settle();
  expect(asked).toHaveLength(2);
  fails = false;
  await tell({ kind: "design.changed", botId: "nova", design: design("trips", "Weekend trips", 2) });
  await vi.waitFor(() => expect(names()).toEqual(["Ferry timetable", "Weekend trips"]));
});
