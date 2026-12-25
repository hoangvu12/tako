import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";

import { initialState, StoreContext, type AppState, type Bot } from "@/state/store";
import { ChatHeadPill } from "./ChatHeadPill";

const bot = (threadId: string, title = "New thread"): Bot => ({
  id: "rooms", threadId, mainThreadId: "main", name: "Rooms", title: "", description: "", notifications: true, color: "Green", unread: false,
  modelSelection: { instanceId: "claude", model: "test" }, messages: [],
  tasks: [{ threadId: "main", title: "Shared chat", createdAt: 1 }, { threadId: "own", title, createdAt: 2 }],
} as unknown as Bot);
const pill = (of: Bot) => renderToStaticMarkup(createElement(StoreContext.Provider,
  { value: { state: { ...initialState } as AppState, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn() } as never },
  createElement(ChatHeadPill, { bot: of, avatar: { state: "idle", motion: "none", motionKey: 0, animated: false } as never, onToggle: vi.fn() })));

it("names a conversation away from the main one", () => {
  expect(pill(bot("own"))).toContain("New conversation");
  expect(pill(bot("own", "Quarter numbers"))).toContain("Quarter numbers");
});

it("never names a teammate's work as a conversation of its own", () => {
  const work = { ...bot("own", "@content · work"), tasks: [bot("own").tasks![0]!, { threadId: "own", title: "@content · work", createdAt: 2, openedBy: { botId: "content", name: "content", kind: "work", at: 2 } }] } as Bot;
  expect(pill(work)).not.toContain("· work");
  expect(pill(bot("own", "@content · work"))).toContain("· work");
});
