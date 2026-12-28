// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type InstanceInfo } from "@/state/store";
import { AttachmentStorageSettings } from "./AttachmentStorageSettings";
import { HiddenEngines } from "@/components/organisms/engines/EnginesSettings";
import { ModelDirectory } from "@/components/organisms/engines/ModelDirectory";
import { OtherOpenAiCompatServers } from "@/components/organisms/engines/OpenAiCompatServers";
import { StoragePane } from "./StoragePane";
import { UsageSection } from "@/components/organisms/usage/UsageSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const totals = { durationMs: 0, costUsd: null, tokens: 0, input: 0, cachedInput: 0, output: 0, steps: 0, tools: 0, errors: 0 };
const run = { id: "run-1", title: "Morning report", startedAt: 1, bots: [], running: false, errors: 0, timed: true, durationMs: 0, costUsd: null };
const answers: Record<string, unknown> = {
  "/api/usage/traces": { from: "", to: "", totals, roots: [run], next: 1 },
  "/api/usage": { groupBy: "bot", groups: [], total: totals },
  "/api/attachment-storage": { usedBytes: 3 * 1024 * 1024, maxBytes: 1024 * 1024 * 1024 },
  "/api/model-providers": { place: "computer", catalog: { origin: "snapshot", updatedAt: "2026-11-01T00:00:00Z", providers: 1, models: 1 }, more: [],
    providers: [{ id: "groq", label: "Groq", section: "fast", wire: "openai", baseUrl: "", listModels: "openai", offered: true, modelCount: 3, connected: [] }] },
  "/api/instances/openai-compat-1": { instances: [] },
  "/api/instances/hidden": { instances: [{ instanceId: "hermes", displayName: "Hermes" }] },
};
const labServer = { instanceId: "openai-compat-1", driverKind: "openai-compat", displayName: "Lab box", snapshot: { state: "available" }, models: { default: "m", options: [] } } as unknown as InstanceInfo;

let root: Root;
let down: boolean;
let asked: string[];
beforeEach(() => {
  forgetAnswers();
  setLocale("en");
  forgetAnswers();
  down = false;
  asked = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    asked.push(`${init?.method ?? "GET"} ${String(input)}`);
    return down ? new Response(JSON.stringify({ error: "down" }), { status: 400 }) : Response.json(answers[String(input).split("?")[0]!] ?? {});
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

const text = () => document.body.textContent ?? "";
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const buttons = (name: string) => [...document.querySelectorAll("button")].filter((one) => one.textContent?.trim() === name || one.getAttribute("aria-label") === name);
async function press(name: string) {
  await act(async () => { for (const button of buttons(name)) button.click(); });
  await settle();
}
async function show(screen: ReactElement, instances: InstanceInfo[] = []) {
  const value = { state: { ...initialState, connected: true, instances }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: screen })));
  await settle();
}

it.each<[string, ReactElement, string]>([
  ["the usage breakdown", createElement(UsageSection), "Runs"],
  ["attachments", createElement(AttachmentStorageSettings), "3 MB of 1024 MB used"],
  ["the list of AI companies", createElement(ModelDirectory), "Groq"],
  ["the disconnected AIs", createElement(HiddenEngines), "Hermes"],
])("%s says when it couldn't load, and loads on Try again", async (_what, screen, loaded) => {
  down = true;
  await show(screen);
  expect(text()).toContain("Couldn't load");
  expect(text()).not.toContain("Checking…");
  down = false;
  await press("Try again");
  expect(text()).toContain(loaded);
  expect(text()).not.toContain("Couldn't load");
});

it("says why more runs couldn't be shown and keeps the ones there", async () => {
  await show(createElement(UsageSection));
  down = true;
  await press("Show more");
  expect(document.querySelector("[role=alert]")?.textContent).toBeTruthy();
  expect(document.querySelectorAll('[data-testid="usage-run"]')).toHaveLength(1);
});

it.each([
  ["Cancel", []],
  ["Remove", ["DELETE /api/instances/openai-compat-1"]],
])("asks before it deletes a server of your own: %s", async (answer, deleted) => {
  await show(createElement(OtherOpenAiCompatServers), [labServer]);
  await press("Remove Lab box");
  expect(asked).toEqual([]);
  await press(answer);
  expect(asked.filter((one) => one.startsWith("DELETE"))).toEqual(deleted);
  await vi.waitFor(() => expect(buttons(answer)).toEqual([]));
});

it.each([
  ["on this computer", {}],
  ["on all your devices", { missingDevices: [] }],
])("says whose files the storage total counts: %s", async (where, linked) => {
  answers["/api/storage/bot-files"] = { folder: "/here", measuring: false, bots: [], ...linked };
  await show(createElement(StoragePane));
  expect(text()).toContain(`0 KB${where}`);
});

it("shows as many bots while it measures as the storage list had last time", async () => {
  const files = (botId: string) => ({ botId, name: botId, ownFolder: null, chats: [] });
  answers["/api/storage/bot-files"] = { folder: "/here", measuring: false, bots: [files("a"), files("b"), files("c")] };
  await show(createElement(StoragePane));
  act(() => root.unmount());
  forgetAnswers();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  await show(createElement(StoragePane));
  expect(document.querySelectorAll("[data-held-place]")).toHaveLength(3);
  expect(text()).toContain("Scratch files");
});
