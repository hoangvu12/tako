// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const f = vi.hoisted(() => ({ config: { onboarding: { completedAt: "2026-11-01", version: 1, hintsSeen: [] as string[] } } }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: { config: f.config }, dispatch: vi.fn() }), api: async () => ({}) }));
vi.mock("./setup-import", () => ({
  localSetupImport: () => true,
}));
vi.mock("./first-run-import", () => ({
  localFinds: () => [],
  memorySource: () => ({ id: "setup:claude", app: "Claude Code" }),
}));

const { useBringNotice } = await import("./bring-notice");
const { forgetPlaceSwitch } = await import("./place-switch");
const { forgetAnswers } = await import("@/state/server-data/kept-answers");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let seen: { fact: boolean | null; find: unknown } | null = null;
function Probe() {
  seen = useBringNotice();
  return null;
}

let root: Root | null = null;
let switching: ((on: boolean) => void) | null = null;
const desktop = (arrived: boolean) => {
  (window as unknown as { takoDesktop: unknown }).takoDesktop = {
    app: { ownPage: true },
    workspaces: { arrived: () => arrived, onSwitching: (callback: (on: boolean) => void) => { switching = callback; return () => { switching = null; }; } },
  };
};
async function mount() {
  root = createRoot(document.createElement("div"));
  await act(async () => { root!.render(createElement(Probe)); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

beforeEach(() => { forgetPlaceSwitch(); forgetAnswers(); seen = null; sessionStorage.clear(); });
afterEach(async () => { await act(async () => root?.unmount()); root = null; });

describe("the bring card waits for a calm moment", () => {
  it("is due on a page the person opened here", async () => {
    desktop(false);
    await mount();
    expect(seen?.fact).toBe(true);
  });

  it("never on the page a switch of place just opened", async () => {
    desktop(true);
    await mount();
    expect(seen?.fact).toBe(false);
  });

  it("goes while a switch of place is under way", async () => {
    desktop(false);
    await mount();
    expect(seen?.fact).toBe(true);
    await act(async () => switching?.(true));
    expect(seen?.fact).toBe(false);
  });
});
