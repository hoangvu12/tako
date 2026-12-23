import { describe, expect, it } from "vite-plus/test";

import { isForChat, sideBot } from "./side-thread";
import { initialState, reducer, visibleMessages, type Action, type AppState, type Message } from "./store";

const message = (id: string, parentId: string | null, at: number, role: Message["role"] = "bot"): Message => ({ id, role, kind: "text", text: id, at, parentId });

const start: AppState = {
  ...initialState,
  bots: [{
    id: "bot", threadId: "main", name: "Scout", title: "", description: "", notifications: false, unread: false, color: "green",
    modelSelection: { instanceId: "fake", model: "fixture" },
    messages: [message("m1", null, 1)], activeLeafId: "m1",
    tasks: [{ threadId: "main", title: "Main", createdAt: 1 }, { threadId: "helper", title: "Helper", createdAt: 1 }],
  }],
};
const after = (state: AppState, ...actions: Action[]) => actions.reduce(reducer, state);
const shown = (state: AppState) => visibleMessages(state.bots[0]!).map(({ text }) => text);
const beside = (state: AppState) => visibleMessages(sideBot(state)!).map(({ text }) => text);
const page = (generation = 0): Action => ({ type: "transcriptSnapshot", threadId: "helper", messages: [message("h1", null, 1)], hasMore: false, activeLeafId: "h1", generation, heldAtStart: [] });
const opened = after(start, { type: "openSideThread", botId: "bot", threadId: "helper" }, page());

describe("a helper's conversation beside the open chat", () => {
  it("keeps both live, each with its own messages", () => {
    const live = after(opened,
      { type: "messageAdded", threadId: "helper", message: message("h2", "h1", 2) },
      { type: "messageAdded", threadId: "main", message: message("m2", "m1", 3) });
    expect(beside(live)).toEqual(["h1", "h2"]);
    expect(shown(live)).toEqual(["m1", "m2"]);
    expect(live.bots[0]!.threadId).toBe("main");
  });

  it("shows a send at once in the conversation it was written in, and takes it back when it fails", () => {
    const sent = after(opened, { type: "send", botId: "bot", threadId: "helper", text: "use blue", sendId: "s1" });
    expect(beside(sent)).toEqual(["h1", "use blue"]);
    expect(shown(sent)).toEqual(["m1"]);
    expect(beside(after(sent, { type: "optimisticMessageRemoved", threadId: "helper", sendId: "s1" }))).toEqual(["h1"]);
  });

  it("stays live while the open chat moves to that conversation and away again", () => {
    const helperOpen = after(opened, { type: "switchTask", botId: "bot", threadId: "helper" },
      { type: "messageAdded", threadId: "helper", message: message("h2", "h1", 2) },
      { type: "taskSwitched", bot: { ...start.bots[0]!, threadId: "helper", messages: [message("h1", null, 1)], activeLeafId: "h1" } },
      { type: "messageAdded", threadId: "helper", message: message("h3", "h2", 3) });
    expect(shown(helperOpen)).toEqual(["h1", "h2", "h3"]);
    expect(beside(helperOpen)).toEqual(["h1", "h2", "h3"]);
    const back = after(helperOpen, { type: "taskSwitched", bot: start.bots[0]! },
      { type: "messageAdded", threadId: "helper", message: message("h4", "h3", 4) });
    expect(shown(back)).toEqual(["m1"]);
    expect(beside(back)).toEqual(["h1", "h2", "h3", "h4"]);
  });

  it("keeps an error in the chat it is about, also once another tab is in front of the helper", () => {
    const shownIn = (state: AppState) => ["main", "helper"].filter((threadId) => isForChat(state.errorHelperThreadId, { threadId, isBeside: threadId === "helper" }));
    const failed = after(opened, { type: "error", message: "The site is down", threadId: "helper" });
    expect(shownIn(failed)).toEqual(["helper"]);
    expect(shownIn(after(failed, { type: "closeSideThread", threadId: "helper" }))).toEqual(["helper"]);
    expect(shownIn(after(opened, { type: "error", message: "The site is down", threadId: "main" }))).toEqual(["main"]);
    expect(shownIn(after(opened, { type: "error", message: "The site is down" }))).toEqual(["main"]);
  });

  it("takes what a reconnect missed from its own page", () => {
    const reconnected = after(opened, { type: "hydrate", bots: start.bots, groups: [], computerControl: {} });
    const caughtUp = after(reconnected, { type: "transcriptSnapshot", threadId: "helper", messages: [message("h1", null, 1), message("h2", "h1", 2)], hasMore: false, activeLeafId: "h2", generation: 0,
      heldAtStart: sideBot(reconnected)!.messages, leafAtStart: "h1" });
    expect(beside(caughtUp)).toEqual(["h1", "h2"]);
  });
});
