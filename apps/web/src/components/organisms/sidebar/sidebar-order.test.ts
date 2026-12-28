import { describe, expect, it } from "vite-plus/test";

import { BOTS_SECTION_ID, PINNED_SECTION_ID, userSectionId } from "@/lib/sidebar-layout";
import { initialState, reducer, type AppState, type Bot, type Message } from "@/state/store";
import { NEW_DEPARTMENT, pinnedBotIds, sidebarOrder, type OrderAsked } from "./sidebar-order";

const bot = (id: string, extra: Partial<Bot> = {}): Bot => ({
  id, threadId: `${id}-thread`, name: id, title: "", description: "", notifications: true, color: "green", unread: false,
  modelSelection: { instanceId: "fake", model: "m" }, messages: [], ...extra,
});
const withBots = (bots: Bot[], sections: string[] = []): AppState => ({ ...initialState, bots, sections });
const orderOf = (state: AppState, asked: Partial<OrderAsked> = {}) =>
  sidebarOrder(state, { shape: "wide", query: "", byRecent: false, needsYouApart: false, pinnedOrder: [], joiningNewSection: null, ...asked });
const loose = (state: AppState, asked: Partial<OrderAsked> = {}) => orderOf(state, asked).sections.find(({ id }) => id === BOTS_SECTION_ID)?.bots;

const START = Date.now() - 60_000;
const said = (id: string, at: number): Message => ({ id, at, role: "bot", kind: "text", text: id });
const lastUsed = (id: string, at: number, unread = false): Partial<Bot> =>
  ({ unread, tasks: [{ threadId: `${id}-thread`, title: "Chat", createdAt: START, updatedAt: at, lastThreadOrderAt: at, unread }] });

describe("the person's own order", () => {
  it("moves no bot when a turn starts or a message arrives", () => {
    const order = ["atlas", "bea", "cora"];
    let state = withBots([bot("atlas", { messages: [said("a1", START + 3)] }), bot("bea", { messages: [said("b1", START + 2)] }), bot("cora", { messages: [said("c1", START + 1)], ...lastUsed("cora", START + 1) })]);
    expect(loose(state)).toEqual(order);
    state = reducer(state, { type: "send", botId: "cora", text: "plan my week", sendId: "s1" });
    expect(loose(state)).toEqual(order);
    state = reducer(state, { type: "botPatched", bot: { ...state.bots.find(({ id }) => id === "cora")!, busy: true, turnStartedAt: Date.now() + 1 } });
    expect(loose(state)).toEqual(order);
    state = reducer(state, { type: "messageAdded", threadId: "bea-thread", message: said("b2", Date.now() + 2) });
    expect(loose(state)).toEqual(order);
  });

  it("puts a working bot first among the pinned ones, unless the person arranged them", () => {
    const state = withBots([bot("atlas", { pinned: true }), bot("bea", { pinned: true, busy: true })]);
    expect(pinnedBotIds(state, { query: "", byRecent: false, pinnedOrder: [] })).toEqual(["bea", "atlas"]);
    expect(pinnedBotIds(state, { query: "", byRecent: false, pinnedOrder: ["atlas", "bea"] })).toEqual(["atlas", "bea"]);
  });
});

describe("by recent activity", () => {
  it("puts a bot with a new message first and the latest chats next, across all sections", () => {
    const fleet = (atlasUnread: boolean) => withBots([
      bot("atlas", lastUsed("atlas", START + 1, atlasUnread)), bot("bea", lastUsed("bea", START + 3)),
      bot("cora", lastUsed("cora", START + 2)), bot("dodo", { ...lastUsed("dodo", START), pinned: true }),
    ]);
    expect(loose(fleet(false), { byRecent: true })).toEqual(["bea", "cora", "atlas"]);
    expect(loose(fleet(true), { byRecent: true })).toEqual(["atlas", "bea", "cora"]);
    expect(orderOf(fleet(true), { byRecent: true }).recency).toEqual(["atlas", "bea", "cora"]);
    expect(orderOf(fleet(true)).recency).toBeNull();
  });
});

describe("who stands where", () => {
  const chief = bot("chief", { chiefOfStaff: true });

  it("says when the main bot is the only one outside every department", () => {
    expect(orderOf(withBots([chief, bot("dodo", { section: "Work" })])).mainBotAlone).toBe(true);
    expect(orderOf(withBots([chief, bot("bea")])).mainBotAlone).toBe(false);
  });

  it("gives the main bot its own place on a phone and pinned bots a section where there are no tiles", () => {
    const state = withBots([chief, bot("atlas", { pinned: true }), bot("bea")]);
    const phone = orderOf(state, { shape: "phone" });
    expect(phone.hero).toBe("chief");
    expect(phone.sections.map(({ id, bots }) => [id, bots])).toEqual([[PINNED_SECTION_ID, ["atlas"]], [BOTS_SECTION_ID, ["bea"]]]);
    const wide = orderOf(state);
    expect(wide.hero).toBeNull();
    expect(wide.sections.map(({ id, bots }) => [id, bots])).toEqual([[BOTS_SECTION_ID, ["chief", "bea"]]]);
  });

  it("puts a bot that is moving to a new section there before the section has a name", () => {
    const order = orderOf(withBots([bot("atlas"), bot("bea")]), { joiningNewSection: "bea" });
    expect(order.sections.map(({ id, bots }) => [id, bots])).toEqual([[BOTS_SECTION_ID, ["atlas"]], [userSectionId(NEW_DEPARTMENT), ["bea"]]]);
  });

  it("finds bots by name and leaves archived ones out", () => {
    const state = withBots([bot("atlas"), bot("bea"), bot("beacon", { hidden: true })]);
    expect(orderOf(state, { query: " BEA " }).matching).toEqual(["bea"]);
    expect(orderOf(state, { query: "zzz" }).isEmpty).toBe(true);
  });
});
