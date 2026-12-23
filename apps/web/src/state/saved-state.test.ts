// @vitest-environment happy-dom
import { describe, expect, it } from "vite-plus/test";

import { savedStateAction, type SavedSnapshot } from "./saved-state";
import { initialState, reducer, type AppState, type Bot, type Message } from "./store";

const said = { id: "m1", at: 1, role: "user", kind: "text", text: "Keep this" } as Message;
const bot = {
  id: "bot-1", threadId: "first", name: "Maus", messages: [said], activeLeafId: "m1",
  tasks: [{ threadId: "first", title: "First", createdAt: 1 }],
} as unknown as Bot;
const start: AppState = { ...initialState, bots: [bot] };

function reread(state: AppState, owner: Parameters<typeof savedStateAction>[0], snapshot: SavedSnapshot) {
  const saved = savedStateAction(owner, snapshot);
  return saved ? reducer(state, saved) : state;
}

describe("savedStateAction", () => {
  it("shows what the server saved after a failed edit and keeps the loaded transcript", () => {
    const loaded = { ...start, bots: [{ ...bot, messages: [said], hasMore: true }] };
    const edited = reducer(loaded, { type: "renameTask", botId: "bot-1", threadId: "first", title: "Renamed" });
    const shown = reread(edited, "bot-1", { bots: [{ ...bot, messages: [], hasMore: false }] });

    expect(shown.bots[0]!.tasks![0]!.title).toBe("First");
    expect(shown.bots[0]!.messages).toEqual([said]);
    expect(shown.bots[0]!.hasMore).toBe(true);
  });

  it("keeps an edit the server saved even though its response was lost", () => {
    const edited = reducer(start, { type: "renameTask", botId: "bot-1", threadId: "first", title: "Renamed" });
    const savedBot = { ...bot, messages: [], tasks: [{ threadId: "first", title: "Renamed", createdAt: 1 }] };
    const shown = reread(edited, "bot-1", { bots: [savedBot] });

    expect(shown.bots[0]!.tasks![0]!.title).toBe("Renamed");
    expect(shown.bots[0]!.messages).toEqual([said]);
  });
});
