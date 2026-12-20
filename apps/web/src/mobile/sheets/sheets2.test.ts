import { describe, expect, it } from "vite-plus/test";
import type { AppEntry } from "@/components/connect-apps/catalog";
import { appIsAdded } from "./ConnectorsSheet";
import { botOpensTo } from "@/state/thread-navigation";
import { phoneIdentity, shownComputer } from "./SettingsSheet";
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

describe("merged app connections", () => {
  const entry: AppEntry = { id: "notion", kind: "remote", label: "Notion", description: "", categories: [], icon: {}, composio: "notion_mcp", remote: "notion-remote", aliases: ["notion_io"] };

  it("recognises each provider and alias as the same connected app", () => {
    for (const id of ["notion", "notion_mcp", "notion-remote", "notion_io"]) expect(appIsAdded(entry, new Set([id]))).toBe(true);
  });

  it("does not treat a different app or an empty inventory as connected", () => {
    expect(appIsAdded(entry, new Set(["slack"]))).toBe(false);
    expect(appIsAdded(entry, new Set())).toBe(false);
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

const place = (id: string, origin: string) => ({ id, origin, environmentId: id, label: id, transport: "https" as const, sessionRef: `token.${id}`, capabilities: {} as never, addedAt: 1, lastUsedAt: 1 });
const records = [place("cloud", "https://d0123456789abcdef0123.dusk.bot"), place("box", "https://box.example.org")];

describe("settings places", () => {
  it("offers Remove this computer only for a computer on screen, never for a dusk cloud", () => {
    expect(shownComputer(records, "box")?.id).toBe("box");
    expect(shownComputer(records, "cloud")).toBeNull();
    expect(shownComputer(records, null)).toBeNull();
  });

  it("names a linked dusk cloud first, else the place on screen, else nothing", () => {
    expect(phoneIdentity(records, "box")).toEqual({ kind: "cloud", name: "cloud" });
    expect(phoneIdentity([records[1]!], "box")).toEqual({ kind: "computer", name: "box" });
    expect(phoneIdentity([], null)).toEqual({ kind: "none" });
  });
});
