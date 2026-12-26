// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";
import { placeForTarget, readOpenChat, rememberOpenChat, rereadDue, restoredChat } from "./open-chat-restore";
import { notePageServer } from "@/lib/page-server";

const bot = (id: string, transcriptLoaded = true) => ({ id, threadId: `t-${id}`, messages: [], transcriptLoaded }) as unknown as Bot;

describe("reopening the chat open when the app closed", () => {
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear();
    vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value); },
      removeItem: (key: string) => { stored.delete(key); }, clear: () => stored.clear() });
  });

  it("waits for the snapshot while nothing is shown, and for a chat the saved list does not have", () => {
    expect(restoredChat("nova", { source: "none", bots: [] })).toBe("wait");
    expect(restoredChat("nova", { source: "none", bots: [bot("nova")] })).toBe("wait");
    expect(restoredChat("nova", { source: "saved", bots: [bot("other")] })).toBe("wait");
  });

  it("opens the bot from the saved list, before the server answers", () => {
    expect(restoredChat("nova", { source: "saved", bots: [bot("nova")] })).toBe("nova");
    expect(restoredChat("nova", { source: "saved", bots: [{ ...bot("nova"), hidden: true }] }), "a hidden bot waits for the snapshot").toBe("wait");
  });

  it("opens the bot once the snapshot has it", () => {
    expect(restoredChat("nova", { hydrated: true, source: "fresh", bots: [bot("nova")] })).toBe("nova");
  });

  it("goes to the list for a bot that was deleted or belongs to another workspace", () => {
    expect(restoredChat("gone", { hydrated: true, source: "fresh", bots: [bot("nova")] })).toBeNull();
  });

  it("remembers the open chat across an app kill, per place, and forgets it on the way to the list", () => {
    sessionStorage.clear(); localStorage.clear();
    rememberOpenChat("nova", "mac");
    sessionStorage.clear();
    expect(stored.size, "kept where an app kill leaves it").toBe(1);
    expect(readOpenChat("mac")).toBe("nova");
    expect(readOpenChat("cloud")).toBeNull();
    rememberOpenChat(null);
    expect(readOpenChat("mac")).toBeNull();
  });

  it("on a page's own workspace, reopens the chat only on the server it was kept for", () => {
    notePageServer("env-one");
    rememberOpenChat("nova", "same-origin");
    expect(readOpenChat("same-origin")).toBe("nova");
    notePageServer("env-two");
    expect(readOpenChat("same-origin"), "another workspace on the same origin").toBeNull();
    notePageServer(null);
    expect(readOpenChat("same-origin"), "the server not known yet").toBeNull();
  });

  it("still reads a chat an older build kept for the session", () => {
    localStorage.clear();
    sessionStorage.setItem("tako.mobile.openChat", JSON.stringify({ place: "mac", chat: "nova" }));
    expect(readOpenChat("mac")).toBe("nova");
    sessionStorage.clear();
  });
});

describe("the stream-down reread", () => {
  it("never runs while a transcript is still loading, since a snapshot read aborts it", () => {
    expect(rereadDue({ bots: [bot("nova", false)] }, false)).toBe(false);
    expect(rereadDue({ bots: [bot("nova")] }, false)).toBe(true);
    expect(rereadDue({ bots: [bot("nova")] }, true)).toBe(false);
  });
});

describe("a link or notification from another saved place", () => {
  const records = [{ id: "mac", environmentId: "env-mac" }, { id: "cloud", environmentId: "env-cloud" }];
  it("names the saved place its chat lives in when that is not the one on screen", () => {
    expect(placeForTarget("env-cloud", records, "mac")).toBe("cloud");
  });
  it("stays put for this place, an unknown place, or no place at all", () => {
    expect(placeForTarget("env-mac", records, "mac")).toBeNull();
    expect(placeForTarget("env-gone", records, "mac")).toBeNull();
    expect(placeForTarget(undefined, records, "mac")).toBeNull();
  });
});
