// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { AmbientRows } from "./AmbientSettingsRows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function showOn(internal: boolean) {
  const prefs = {
    available: true, platform: "win32", island: false, dock: true, size: "medium", display: "built-in", order: [],
    displays: [{ id: 1, internal, label: "" }, { id: 2, internal: false, label: "" }],
  };
  vi.stubGlobal("duskDesktop", { ambient: { prefs: async () => prefs, set: async () => prefs } });
  await act(async () => root.render(createElement(AmbientRows)));
  return host.querySelector<HTMLElement>('[data-settings-select="ambient-display"]')!;
}

it("shows a PC without a built-in screen the display the dock really uses", async () => {
  expect((await showOn(false)).textContent).toContain("Main display");
});

it("keeps the built-in display on a laptop", async () => {
  expect((await showOn(true)).textContent).toContain("Built-in display");
});
