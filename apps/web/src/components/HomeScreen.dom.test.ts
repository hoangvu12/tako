// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { HomeView } from "../../../desktop/home-window.mjs";
import { setLocale } from "@/lib/i18n";
import { HomeScreen } from "./HomeScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("says where the bots are moving, and asks main again when the network comes back", async () => {
  let view: HomeView = { screen: "opening" };
  const bridge = { state: async () => view, onState: () => () => {}, retry: vi.fn(async () => view) };
  await act(async () => { root.render(createElement(HomeScreen, { bridge })); });
  expect(host.querySelector("[role='status']")?.textContent).toBe("Opening…");
  view = { screen: "moving", name: "Office" };
  await act(async () => { window.dispatchEvent(new Event("online")); });
  expect(host.querySelector("[role='status']")?.textContent).toBe("Moving to Office… almost done");
});
