// @vitest-environment happy-dom
import { Component, createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { DESKTOP, engine, makeBot, PINNED_TO_CLOUD } from "@/testing/computer-panel";
import type { AppState } from "@/state/store";

vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useDesktopCapabilities: () => DESKTOP,
}));
vi.mock("./LiveDesktop", () => { throw new TypeError("Failed to fetch dynamically imported module: /src/components/organisms/computers/LiveDesktop.tsx"); });
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: async (path: string) => {
    if (path.startsWith("/api/bots/bot/computer/screenshot")) return { png: "POLLED", format: "png" };
    if (path.startsWith("/api/bots/bot/computer/control")) return { held: false, helpReason: null };
    if (path.startsWith("/api/bots/bot/computer?")) return { surface: "cloud", backend: "vps", configured: true, ready: true, managed: true, imageMatches: true, container: "running" };
    return {};
  },
}));

const { ComputerPanel } = await import("./ComputerPanel");
const { BotEditorStore, initialState } = await import("@/state/store");

const bot = makeBot({ id: "bot", busy: false, tasks: PINNED_TO_CLOUD });

class Catch extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  render() { return this.state.error ? createElement("p", { "data-crashed": "" }) : this.props.children; }
}

let root: Root;
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

beforeAll(async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(window.location, "reload").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
  const state: AppState = { ...initialState, hydrated: true, bots: [bot], instances: [engine], config: { vps: { configured: true } } as AppState["config"] };
  const value = { state, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  flushSync(() => root.render(createElement(Catch, null, createElement(BotEditorStore, { value, children: createElement(ComputerPanel, { bot }) }))));
  await settle();
});
afterAll(() => root.unmount());

describe("the computer's screen when the viewer's code cannot load", () => {
  it("never takes the panel down, and shows the computer in pictures instead", async () => {
    expect(document.querySelector("[data-crashed]")).toBeNull();
    await expect.poll(() => document.querySelector("[data-inline-computer] img")?.getAttribute("src")).toBe("data:image/png;base64,POLLED");
    expect(document.querySelector("[data-inline-computer]")?.getAttribute("data-stage")).toBe("screen");
  });
});
