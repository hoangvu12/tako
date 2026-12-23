import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setChatCovered } from "@/lib/chat-in-front";
import { initialState, reducer, type AppState, type Bot } from "./store";
import { threadInView } from "./thread-in-view";

const bot = { id: "ada", name: "Ada", threadId: "main", tasks: [{ threadId: "main" }, { threadId: "helper" }], messages: [] } as unknown as Bot;
const chat: AppState = { ...initialState, bots: [bot], selectedId: "ada" };
const withHelper = reducer(chat, { type: "openSideThread", botId: "ada", threadId: "helper" });
const inView = (state: AppState) => ["main", "helper"].filter((threadId) => threadInView(state, threadId));

let focused = true;
beforeEach(() => { focused = true; vi.stubGlobal("document", { hasFocus: () => focused }); });
afterEach(() => { setChatCovered(false); vi.unstubAllGlobals(); });

it("counts the open chat and the helper in front beside it", () => {
  expect(inView(chat)).toEqual(["main"]);
  expect(inView(withHelper)).toEqual(["main", "helper"]);
});

it("leaves out the open chat while something covers it, and everything while the window is behind another", () => {
  setChatCovered(true);
  expect(inView(chat)).toEqual([]);
  expect(inView(withHelper)).toEqual(["helper"]);
  setChatCovered(false);
  focused = false;
  expect(inView(withHelper)).toEqual([]);
});
