// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot } from "@/state/store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { Sidebar } = await import("./Sidebar");
const { BotEditorStore, initialState } = await import("@/state/store");

const NAMES = Array.from({ length: 60 }, (_, index) => `Bot ${index + 1}`);
const bots = (): Bot[] => NAMES.map((name, index) => ({
  id: `bot-${index}`, threadId: `thread-${index}`, name, title: "", description: "", color: "green", notifications: true, unread: false, busy: false,
  modelSelection: { instanceId: "test", model: "m" }, messages: [], tasks: [],
}));

let root: Root;
let host: HTMLDivElement;

function show(list: Bot[]) {
  const state: AppState = { ...initialState, bots: list, hydrated: true, connected: true };
  const value = { state, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  act(() => root.render(createElement(BotEditorStore, { value, children: createElement(Sidebar, { beside: 300, open: true, onClose: () => {} }) })));
}

const listedBots = () => [...host.querySelectorAll<HTMLElement>("[data-sidebar-bot-row]")];
const withoutFace = () => listedBots().filter((row) => !row.querySelector("[role=img]"));

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("opens a long list with the first rows' faces, brings in the rest, and keeps them when the list is sent again", async () => {
  show(bots());
  expect(listedBots()).toHaveLength(NAMES.length);
  expect(withoutFace().length).toBeGreaterThan(0);
  const firstWithout = listedBots().indexOf(withoutFace()[0]!);
  expect(firstWithout * 52).toBeGreaterThanOrEqual(innerHeight);

  for (let left = 100; left > 0 && withoutFace().length > 0; left -= 1) await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(withoutFace()).toHaveLength(0);
  show(bots());
  expect(withoutFace()).toHaveLength(0);
});

it("has the faces of rows scrolled to before the next frame", () => {
  show(bots());
  expect(withoutFace().length).toBeGreaterThan(0);
  act(() => void document.dispatchEvent(new Event("scroll")));
  expect(withoutFace()).toHaveLength(0);
});
