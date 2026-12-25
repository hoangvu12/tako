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
  vi.restoreAllMocks();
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

it("brings in the faces of the rows in view first after a scroll", async () => {
  const ROW_PX = 58, inView = NAMES.length - 10;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return new DOMRect(0, (listedBots().indexOf(this.closest("[data-sidebar-bot-row]") as HTMLElement) - inView) * ROW_PX, 40, 40);
  });
  show(bots());
  const missing = withoutFace().length;
  expect(withoutFace()).toEqual(expect.arrayContaining(listedBots().slice(inView)));

  for (let left = 100; left > 0 && withoutFace().length === missing; left -= 1) await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  expect(withoutFace().length).toBeGreaterThan(0);
  expect(listedBots().slice(inView).filter((row) => withoutFace().includes(row))).toHaveLength(0);
});
