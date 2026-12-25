// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Bot, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: (() => {}) as (...args: unknown[]) => void, instances: [] as unknown[], advanced: true,
  refreshInstances: (() => Promise.resolve()) as () => Promise<void>, refreshModels: ((_id: string) => Promise.resolve()) as (id: string) => Promise<void> }));
const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", () => ({ api, ApiError: Error }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
// The store's refresh callbacks keep one identity across renders, as the real store's do.
const refresh = { instances: () => fixture.refreshInstances(), models: (id: string) => fixture.refreshModels(id) };
vi.mock("@/state/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/state/store")>()),
  useStore: () => ({
    state: { instances: fixture.instances, bots: [], modelVariantSessions: {}, config: {} },
    dispatch: fixture.dispatch,
    refreshInstances: refresh.instances,
    refreshModels: refresh.models,
  }),
}));

const { ModelPicker } = await import("./ModelPicker");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const available = { state: "available", version: "1.0.0", authenticated: true } as const;
const opencode = {
  instanceId: "opencodeGo", driverKind: "opencodeGo", displayName: "OpenCode", access: "subscription", snapshot: available,
  models: { default: "free", options: [{ id: "free", label: "Free model" }] },
} as unknown as InstanceInfo;
const codex = {
  instanceId: "codex", driverKind: "codex", displayName: "Codex", access: "subscription", snapshot: available,
  models: { default: "gpt-5.6", options: [{ id: "gpt-5.6", label: "GPT-5.6" }] },
} as unknown as InstanceInfo;
const busyBot = {
  id: "milo", threadId: "thread-1", name: "Milo", title: "", description: "", notifications: true, color: "green", unread: false,
  busy: true, modelSelection: { instanceId: "opencodeGo", model: "free" }, messages: [],
} as unknown as Bot;

let host: HTMLDivElement;
let root: Root;
const trigger = () => host.querySelector<HTMLButtonElement>('[data-tour="model"]')!;

beforeEach(() => {
  fixture.advanced = true;
  api.mockReset();
  api.mockResolvedValue({ ok: true });
  fixture.dispatch = vi.fn();
  fixture.instances = [opencode, codex];
  fixture.refreshInstances = () => Promise.resolve();
  fixture.refreshModels = () => Promise.resolve();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(ModelPicker, { bot: busyBot, threadId: "thread-1" })));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the header model chip", () => {
  it("stays usable while the bot works (a pick is for the next message)", () => {
    expect(trigger().disabled).toBe(false);
  });
});

describe("a picker that opens before its engine has listed its models", () => {
  // Engines read their model lists lazily, so a fresh start can hand the picker an engine with none listed yet.
  const sonnet = { id: "claude-sonnet-5", label: "Claude Sonnet 5" };
  const claude = (options: Array<{ id: string; label: string; custom?: boolean }>) => ({
    instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", access: "subscription",
    snapshot: { state: "available", version: "2.1.300", authenticated: true }, models: { default: "claude-sonnet-5", options },
  }) as unknown as InstanceInfo;
  const onClaude = { ...busyBot, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } } as Bot;
  const text = () => document.querySelector("[data-model-picker-content]")?.textContent ?? "";
  let arrive: () => void;
  const readList = (listed: Array<{ id: string; label: string; custom?: boolean }>) => {
    const read = new Promise<void>((resolve) => { arrive = () => { fixture.instances = [claude(listed), codex]; resolve(); }; });
    fixture.refreshInstances = vi.fn(() => read);
    fixture.refreshModels = vi.fn(() => read);
  };

  it.each([
    ["the model chip", () => {
      act(() => root.render(createElement(ModelPicker, { bot: { ...onClaude, busy: false }, threadId: "thread-1" })));
      act(() => trigger().click());
    }],
  ])("opened by %s, says it is loading, then lands on the engine's own models when they arrive", async (_by, openPicker) => {
    fixture.instances = [claude([]), codex];
    readList([sonnet]);
    act(() => root.render(createElement(ModelPicker, { bot: onClaude, threadId: "thread-1" })));
    openPicker();
    expect(text()).toContain("Loading Claude models");
    expect(text()).not.toContain("No local models found");
    await act(async () => arrive());
    expect(text()).toContain("Claude Sonnet 5");
    expect(text()).not.toContain("Loading Claude models");
    expect(text()).not.toContain("No local models found");
    expect(text()).not.toContain("Back to Claude models");
  });

});

it("says to stop the bot first when it started working while the switch was being confirmed", async () => {
  const idle = { ...busyBot, busy: false, approvalMode: "custom" } as unknown as Bot;
  act(() => root.render(createElement(ModelPicker, { bot: idle, threadId: "thread-1" })));
  act(() => trigger().click());
  const row = [...document.querySelectorAll<HTMLElement>("[data-model-picker-content] [data-model-row] button")].find((button) => button.textContent?.includes("GPT-5.6"))!;
  await act(async () => row.click());
  act(() => root.render(createElement(ModelPicker, { bot: { ...idle, busy: true }, threadId: "thread-1" })));
  const confirm = [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Switch with ask")!;
  await act(async () => confirm.click());
  expect(document.querySelector("[data-notice-toast=model]")?.textContent).toContain("Stop the reply first to switch to GPT-5.6");
  expect(fixture.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "setModel" }));
});
