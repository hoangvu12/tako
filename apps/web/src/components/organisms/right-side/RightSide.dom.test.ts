// @vitest-environment happy-dom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { NEW_PAGE, emptyRightSide } from "@/state/right-side";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot } from "@/state/store";
import { RightSide } from "./RightSide";
import { useSideKeys } from "./use-side-keys";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const noDevices = { tailnet: false, devices: [] };

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  forgetAnswers();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete window.takoDesktop;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ada = { id: "ada", name: "Ada", threadId: "ada-main", mainThreadId: "ada-main", title: "", description: "", color: "blue", tasks: [], messages: [], modelSelection: { instanceId: "fake", model: "fake" } } as unknown as Bot;

const actions: Action[] = [{ type: "openTab", tab: { kind: "tasks" } }, { type: "frontTab", id: NEW_PAGE }];
const onNewPage: AppState = actions.reduce(reducer, { ...initialState, bots: [ada], selectedId: "ada", rightSide: emptyRightSide });

function Side() {
  useSideKeys({ chatId: "ada", hasBot: true, shown: true });
  return createElement(RightSide, { bot: ada, chatId: "ada" });
}
function App() {
  const [state, dispatch] = useReducer(reducer, onNewPage);
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children: createElement(Side) });
}
const tabs = () => [...host.querySelectorAll<HTMLElement>("[role=tab]")];
const isOpen = () => tabs().map((tab) => tab.getAttribute("aria-selected"));

async function open() {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => Response.json(String(input) === "/api/devices" ? noDevices : {}));
  window.takoDesktop = {} as typeof window.takoDesktop;
  await act(async () => root.render(createElement(App)));
  expect(isOpen()).toEqual(["false", "false"]);
}

it("lets the Tab key reach the open tabs from the New page", async () => {
  await open();
  expect(tabs().filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
});

it("goes from the New page to the last tab on Ctrl+Shift+Tab", async () => {
  await open();
  await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true, shiftKey: true, cancelable: true })); });
  expect(isOpen()).toEqual(["false", "true"]);
});
