// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { NEW_PAGE, emptyRightSide } from "@/state/right-side";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot } from "@/state/store";
import { RightSide } from "./RightSide";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ada = { id: "ada", name: "Ada", threadId: "ada-main", mainThreadId: "ada-main", title: "", description: "", color: "blue", tasks: [], messages: [], modelSelection: { instanceId: "fake", model: "fake" } } as unknown as Bot;

it("lets the Tab key reach the open tabs from the New page", async () => {
  vi.stubGlobal("fetch", async () => new Response("{}", { headers: { "content-type": "application/json" } }));
  const actions: Action[] = [{ type: "openTab", tab: { kind: "tasks" } }, { type: "frontTab", id: NEW_PAGE }];
  const start: AppState = { ...initialState, bots: [ada], selectedId: "ada", rightSide: emptyRightSide };
  const state = actions.reduce(reducer, start);
  const value = { state, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(RightSide, { bot: ada, chatId: "ada" }) })));
  const tabs = [...host.querySelectorAll<HTMLElement>("[role=tab]")];
  expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(tabs.map(() => "false"));
  expect(tabs.filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
});
