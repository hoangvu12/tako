import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";
const fixtureAt = Date.UTC(2026, 8, 7, 12);
const avatarBots: Bot[] = ["Atlas", "Juniper"].map((name, i) => ({
  id: name.toLowerCase(), threadId: "thread-" + name.toLowerCase(), name,
  title: "Test bot", description: "",
  notifications: false, color: i ? "purple" : "green", unread: false,
  avatarUrl: "/api/attachments/fixture-" + i + ".png", avatarCrop: i ? "rounded" : "circle",
  modelSelection: { instanceId: "fixture", model: "fixture-model" },
  tasks: [{ threadId: "thread-" + name.toLowerCase(), title: "Task", createdAt: fixtureAt,
    usage: { input: 100, output: 20, costUsd: 0.01, turns: 1 } }],
  messages: [],
}));
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return { ...actual, useStore: () => ({ state: { ...actual.initialState, bots: avatarBots }, dispatch: vi.fn() }) };
});
// Replaced whole rather than spread over: its context default reads window.takoDesktop at import time, and there is no DOM.
vi.mock("@/components/organisms/app-frame/DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false } } }),
  useCaptionChrome: () => ({}),
}));
vi.mock("react-dom", async (original) => ({ ...await original<object>(), createPortal: (children: unknown) => children }));
import { RunRow } from "./UsageSection";
const render = (component: Parameters<typeof renderToStaticMarkup>[0]) => {
  vi.stubGlobal("window", { takoDesktop: undefined });
  vi.stubGlobal("document", { body: {} });
  return renderToStaticMarkup(component);
};
afterEach(() => vi.unstubAllGlobals());
describe("uploaded bot identity portraits", () => {
  it("shows a usage run with the uploaded portrait of the bot that started it, and names every bot it brought in", () => {
    const root = { id: "thread-atlas~t1", title: "Plan the launch", source: "person" as const, startedAt: fixtureAt, endedAt: fixtureAt + 5_000,
      running: false, timed: true, usageStatus: "complete" as const, bots: [{ id: "atlas", name: "Atlas" }, { id: "juniper", name: "Juniper" }],
      durationMs: 5_000, costUsd: 0.12, tokens: 1_200, input: 1_000, cachedInput: 400, output: 200, steps: 3, tools: 2, errors: 0 };
    const html = render(createElement(RunRow, { root, onOpen: vi.fn() }));
    expect(html).toContain('<img src="/api/attachments/fixture-0.png"');
    expect(html).toContain("Atlas, Juniper");
    expect(html).toContain("Plan the launch");
  });
});
