import { describe, expect, it } from "vite-plus/test";
import { botOpensTo } from "@/state/thread-navigation";
import { phoneIdentity } from "./SettingsSheet";
import { swipeOffset, swipeRestingPosition } from "./SwipeRow";

describe("swipe row release", () => {
  it("uses the flick direction to open or close beyond the midpoint", () => {
    expect(swipeRestingPosition(-20, -300, 132)).toBe(-132);
    expect(swipeRestingPosition(-100, 300, 132)).toBe(0);
    expect(swipeRestingPosition(-65, 0, 132)).toBe(0);
    expect(swipeRestingPosition(-67, 0, 132)).toBe(-132);
  });

  it("tracks the finger inside its bounds and limits overshoot at either edge", () => {
    expect(swipeOffset(-70, 132)).toBe(-70);
    expect(swipeOffset(-132, 132)).toBe(-132);
    expect(swipeOffset(0, 132)).toBe(0);
    expect(swipeOffset(-1000, 132)).toBeGreaterThan(-180);
    expect(swipeOffset(-1000, 132)).toBeLessThan(-132);
    expect(swipeOffset(1000, 132)).toBeGreaterThan(0);
    expect(swipeOffset(1000, 132)).toBeLessThan(48);
  });
});

describe("routine results navigation", () => {
  const tasks = [{ threadId: "current-task" }, { threadId: "main-chat" }];

  it("opens the bot's starred chat, where its routines work", () => {
    expect(botOpensTo({ threadId: "current-task", mainThreadId: "main-chat", tasks })).toBe("main-chat");
  });

  it("falls back to the current conversation when there is no main chat", () => {
    expect(botOpensTo({ threadId: "current-task", tasks })).toBe("current-task");
  });
});

const place = (id: string, origin: string) => ({ id, origin, environmentId: id, label: id, transport: "https" as const, sessionRef: `token.${id}` as const, capabilities: {} as never, addedAt: 1, lastUsedAt: 1 });
const records = [place("attic", "https://attic.example.org"), place("box", "https://box.example.org")];

describe("settings places", () => {
  it("names the place on screen, else nothing", () => {
    expect(phoneIdentity(records, "box")).toEqual({ kind: "computer", name: "box" });
    expect(phoneIdentity([], null)).toEqual({ kind: "none" });
  });
});
