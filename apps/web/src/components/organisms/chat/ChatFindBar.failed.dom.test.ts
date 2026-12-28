// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState } from "@/state/store";
import { ChatFindBar } from "./ChatFindBar";
import { holdEveryRequest, type Asked } from "@/components/organisms/skills/testing/skills-screen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const store = { state: initialState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
let root: Root, asked: Asked[];
beforeEach(async () => {
  setLocale("en");
  vi.useFakeTimers();
  asked = holdEveryRequest();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(BotEditorStore, { value: store, children: createElement(ChatFindBar, { threadId: "t1", onClose: () => {} }) })));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const input = () => document.querySelector("input")!;
const tryAgain = () => document.querySelector<HTMLButtonElement>('button[aria-label="Search didn\'t work. Try again."]');
async function type(words: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), words);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await pass(1_000);
}
const answer = async (body: object, status = 200) => { asked.at(-1)!.reply(body, status); await pass(0); };

it("a search that failed says so in the bar, and asks again on a press, on Enter and on other words", async () => {
  await type("ferry");
  await answer({ error: "no" }, 500);
  await act(async () => tryAgain()!.click());
  expect(asked).toHaveLength(2);
  expect(document.activeElement).toBe(input());
  await answer({ error: "no" }, 500);
  await act(async () => { input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  expect(asked).toHaveLength(3);
  await answer({ error: "no" }, 500);
  expect(tryAgain()).not.toBeNull();
  await type("ferries");
  expect(asked).toHaveLength(4);
  await answer({ hits: [] });
  expect(tryAgain()).toBeNull();
  expect(document.body.textContent).toContain("No results");
});
