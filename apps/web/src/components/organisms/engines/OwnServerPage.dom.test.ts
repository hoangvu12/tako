// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { BotEditorStore, initialState, type InstanceInfo, type useStore } from "@/state/store";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { OwnServerPage } from "./OwnServerPage";

const FIRST_SERVER = {
  instanceId: "openaiCompat", driverKind: "openai-compat", displayName: "Other (OpenAI-compatible)",
  snapshot: { state: "available" }, models: { default: "m", options: [] },
} as InstanceInfo;
const ANTHROPIC_SERVER = { id: "custom-anthropic", label: "Anthropic-compatible", section: "custom", wire: "anthropic", baseUrl: "", listModels: "none", offered: true, modelCount: 0, connected: [] };

let host: HTMLDivElement;
let root: Root;
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
function show(config: Record<string, unknown>) {
  const store = { state: { ...initialState, config, instances: [FIRST_SERVER] }, dispatch: vi.fn(), refreshInstances: vi.fn(async () => {}) } as unknown as ReturnType<typeof useStore>;
  flushSync(() => root.render(createElement(BotEditorStore, { value: store, children: createElement(OwnServerPage) })));
}
const firstServer = () => host.querySelector('[data-key-row="openaiCompat"]');

beforeEach(() => {
  forgetAnswers();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    place: "computer", catalog: { origin: "snapshot", updatedAt: "2026-11-01T00:00:00Z", providers: 1, models: 1 }, providers: [ANTHROPIC_SERVER], more: [],
  })));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("keeps the first server's settings, with its reply wait, only for someone who saved one", async () => {
  show({ openaiCompat: { url: "" } });
  await settle();
  expect(firstServer()).toBeNull();
  show({ openaiCompat: { url: "http://localhost:11434/v1" } });
  flushSync(() => firstServer()!.querySelector<HTMLButtonElement>("[data-key-add], [data-key-replace], [data-key-open]")!.click());
  expect(document.querySelector('[role="combobox"][aria-label="How long to wait for Other (OpenAI-compatible) to reply"]')).not.toBeNull();
});

it("offers every kind of server in one place", async () => {
  show({});
  await settle();
  expect([...host.querySelectorAll("button")].some((button) => button.textContent === "Add server")).toBe(true);
  expect(host.textContent).toContain("LM Studio");
  expect(host.textContent).toContain("Anthropic-compatible");
});
