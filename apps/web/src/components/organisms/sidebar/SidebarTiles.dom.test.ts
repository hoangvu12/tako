// @vitest-environment happy-dom
import { act } from "react";
import { describe, expect, it } from "vite-plus/test";

import { setPinnedCircleOrder } from "@/lib/sidebar-preferences";
import { reducer, type Bot } from "@/state/store";
import { sidebarBot, sidebarPage } from "@/testing/sidebar-page";

const pin = (id: string, extra: Partial<Bot> = {}) => sidebarBot(id, { pinned: true, ...extra });
const tiles = (...bots: Bot[]) => sidebarPage({ bots, selectedId: "", activeView: "chat" });
const three = () => tiles(pin("atlas"), pin("beacon"), pin("comet"));
const thread = (threadId: string, extra = {}) => ({ threadId, title: threadId, createdAt: 1, ...extra });

describe("a pinned bot's tile", () => {
  it("is marked when its chat is open, and says when it works, waits or is unread", async () => {
    const page = await tiles(pin("atlas"), pin("busy", { busy: true }), pin("asks", { activity: "waiting-on-you" }), pin("news", { unread: true }));
    const mark = (id: string, name: string) => page.row(id).querySelector(`[data-testid="${name}"]`);
    expect(mark("busy", "working-dot")).not.toBeNull();
    expect(mark("asks", "waiting-dot")).not.toBeNull();
    expect(mark("news", "unread-dot")).not.toBeNull();
    expect(page.row("news").getAttribute("aria-label")).toBe("news · Unread");
    await page.press(page.row("atlas"));
    expect(page.all("[data-sidebar-tile][aria-current=page]")).toEqual([page.row("atlas")]);
  });

  it("opens its chat on Enter, with no dot for an unread line in another thread", async () => {
    const page = await tiles(pin("atlas", { threadId: "main", mainThreadId: "main", unread: true, tasks: [thread("main"), thread("work", { unread: true })] }));
    expect(page.row("atlas").querySelector('[data-testid="unread-dot"]')).toBeNull();
    await page.type(page.row("atlas"), "Enter");
    expect(page.actions).toEqual([{ type: "select", id: "atlas" }]);
  });

  it("opens the other thread when that one waits on the person", async () => {
    const page = await tiles(pin("atlas", { threadId: "main", mainThreadId: "main", tasks: [thread("main"), thread("work", { activity: "waiting-on-you" })] }));
    await page.type(page.row("atlas"), "Enter");
    expect(page.actions).toEqual([{ type: "switchTask", botId: "atlas", threadId: "work" }]);
  });

  it("is marked offline until its computer is back", async () => {
    const page = await tiles(pin("atlas", { device: { id: "laptop-c", name: "laptop-c" }, deviceOffline: true }));
    expect(page.row("atlas").querySelector('[data-testid="offline-mark"]')).not.toBeNull();
    expect(page.row("atlas").getAttribute("aria-label")).toBe("atlas · laptop-c is offline");
    await page.update((state) => reducer(state, { type: "botPatched", bot: { ...state.bots[0]!, deviceOffline: false } }));
    expect(page.row("atlas").querySelector('[data-testid="offline-mark"]')).toBeNull();
  });
});

describe("arranging the tiles", () => {
  const altArrow = { altKey: true };

  it("follows the saved order, and lets nothing be dragged when there is one tile", async () => {
    const page = await three();
    await act(async () => setPinnedCircleOrder(["comet", "atlas"]));
    expect(page.tiles()).toEqual(["comet", "atlas", "beacon"]);
    await page.update((state) => ({ ...state, bots: [pin("atlas"), sidebarBot("beacon")] }));
    expect(page.row("atlas").getAttribute("draggable")).toBe("false");
  });

  it("moves a tile with Alt and an arrow, says where it went, and stays put at the end of the row", async () => {
    const page = await three();
    await page.type(page.row("atlas"), "ArrowDown", altArrow);
    expect(page.tiles()).toEqual(["beacon", "atlas", "comet"]);
    expect(page.find("[data-sidebar-tiles] [role=status]").textContent).toContain("atlas");
    await page.type(page.row("beacon"), "ArrowUp", altArrow);
    await page.type(page.row("beacon"), "ArrowDown", { altKey: true, shiftKey: true });
    expect(page.tiles()).toEqual(["beacon", "atlas", "comet"]);
  });

  it("puts a dragged tile where it is dropped, and ignores anything else dropped there", async () => {
    const page = await three();
    const carried = new Map<string, string>();
    const dataTransfer = { get types() { return [...carried.keys()]; }, setData: (type: string, value: string) => { carried.set(type, value); }, getData: (type: string) => carried.get(type) ?? "" };
    const send = (id: string, type: string, clientX = 0) => act(async () => {
      page.row(id).dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer, clientX, clientY: 0 }));
    });
    await send("comet", "dragstart");
    await send("atlas", "drop", -10);
    expect(page.tiles()).toEqual(["comet", "atlas", "beacon"]);
    carried.clear();
    carried.set("application/x-tako-folder", "beacon");
    await send("comet", "drop", -10);
    expect(page.tiles()).toEqual(["comet", "atlas", "beacon"]);
  });
});
