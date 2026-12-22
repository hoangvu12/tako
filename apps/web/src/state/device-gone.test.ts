// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { ChatNotice } from "@/components/ChatErrorBanner";
import { setLocale } from "@/lib/i18n";
import { SheetHost } from "@/mobile/SheetHost";
import type { MobileSheet } from "@/mobile/sheets";
import { StoreProvider, useStore } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const laptop = { id: "laptop-c", name: "laptop-c" };
const bot = (id: string, name: string, extra: object = {}) => ({ id, threadId: `${id}-thread`, name, title: "", description: "", notifications: true, unread: false, color: "green", modelSelection: { instanceId: "fake", model: "m" }, ...extra });
const bots = [bot("away", "Juniper", { device: laptop, deviceOffline: true }), bot("hidden", "Tucked", { hidden: true }), bot("here", "Sage")];
const groups = [{ id: "desk", threadId: "desk-thread", name: "Desk", memberIds: ["away"], defaultResponder: { kind: "mentions" }, bulletin: "", unread: false, createdAt: 1, messages: [], device: laptop, deviceOffline: true }];
const page = { messages: [{ id: "m1", role: "bot", kind: "text", text: "Kept on the laptop", at: 1 }], hasMore: false };

class FixtureEventSource {
  static opened: FixtureEventSource[] = [];
  onmessage: ((event: { data: string; lastEventId: string }) => void) | null = null;
  constructor() { FixtureEventSource.opened.push(this); }
  close() {}
}

let store: ReturnType<typeof useStore>;
let root: Root;
let frames: number;
let listed: { bots: object[]; groups: object[] };
let answerDelete: (response: Response) => void;
const closed = vi.fn(), ownerGone = vi.fn();

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const send = async (frame: object) => { FixtureEventSource.opened.at(-1)!.onmessage!({ data: JSON.stringify(frame), lastEventId: `run:${frames++}` }); await settle(); };
const dispatch = async (action: Parameters<typeof store.dispatch>[0]) => { await act(async () => store.dispatch(action)); await settle(); };

function Screen({ sheet }: { sheet: MobileSheet | null }) {
  store = useStore();
  return [createElement(ChatNotice, { key: "notice", notice: store.state.notice }), createElement(SheetHost, { key: "sheet", sheet, open: Boolean(sheet), onClose: closed, onOwnerGone: ownerGone, onOpenSheet() {}, onOpenChat() {} })];
}
async function start(sheet: MobileSheet | null = null) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Screen, { sheet }))));
  await settle();
  await send({ kind: "hello", resumed: false, cursor: "run:0" });
  await vi.waitFor(async () => { await settle(); expect(store.state.hydrated).toBe(true); });
}

beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  frames = 0;
  listed = { bots, groups };
  closed.mockClear();
  ownerGone.mockClear();
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => init?.method === "DELETE"
    ? new Promise<Response>((resolve) => { answerDelete = resolve; })
    : Promise.resolve(new Response(JSON.stringify(path.startsWith("/api/threads/") ? page : path.startsWith("/api/transcripts") ? { threads: [...bots, ...groups].map(({ threadId }) => ({ threadId, ...page })) } : path.startsWith("/api/bots?") ? listed : path.startsWith("/api/routines") ? { routines: [], runs: [] } : path.startsWith("/api/webhooks") ? { webhooks: [], attempts: [] } : path.startsWith("/api/instances") ? { instances: [] } : {}))));
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

it.each([
  ["bot", "away", { kind: "bot.deleted", botId: "away" }, "Juniper"],
  ["group", "desk", { kind: "group.deleted", groupId: "desk" }, "Desk"],
])("moves on from the open chat of a %s whose device is gone and says why", async (_kind, id, frame, name) => {
  await start();
  await dispatch({ type: "select", id });
  await send(frame);
  expect(store.state.selectedId).toBe(id === "desk" ? "away" : "here");
  expect(document.body.textContent).toContain(`${name} on laptop-c is no longer available, so its chat was closed.`);
});

it.each([
  ["bot", "away", { kind: "bot.deleted", botId: "away" }, { kind: "bot", bot: { ...bots[0], deviceOffline: false } }],
  ["group", "desk", { kind: "group.deleted", groupId: "desk" }, { kind: "group", group: { ...groups[0], messages: undefined, deviceOffline: false } }],
])("shows the messages of a %s again once its device is back", async (_kind, id, gone, back) => {
  await start();
  await send(gone);
  await send(back);
  const messages = () => [...store.state.bots, ...store.state.groups].find((one) => one.id === id)!.messages;
  await vi.waitFor(async () => { await settle(); expect(messages()).toMatchObject([{ text: "Kept on the laptop" }]); });
});

it.each([
  ["bot", "away", { kind: "bot.deleted", botId: "away" }],
  ["group", "desk", { kind: "group.deleted", groupId: "desk" }],
])("closes the open panel of a %s whose device is gone instead of showing the next bot's", async (_kind, id, frame) => {
  await start();
  await dispatch({ type: "select", id });
  await dispatch({ type: "toggleSettings", open: true });
  await send(frame);
  expect(store.state.settingsOpen).toBe(false);
});

it("closes the panel of a bot that was gone when the app came back", async () => {
  await start();
  await dispatch({ type: "select", id: "away" });
  await dispatch({ type: "toggleSettings", open: true });
  listed = { bots: bots.slice(1), groups: [] };
  await send({ kind: "hello", resumed: false, cursor: "run:0" });
  await vi.waitFor(async () => { await settle(); expect(store.state.selectedId).toBe("here"); });
  expect(store.state.settingsOpen).toBe(false);
});

it("keeps the panel of another bot open", async () => {
  await start();
  await dispatch({ type: "select", id: "here" });
  await dispatch({ type: "toggleSettings", open: true });
  await send({ kind: "bot.deleted", botId: "away" });
  expect(store.state).toMatchObject({ selectedId: "here", settingsOpen: true });
});

it("opens no chat when only a hidden bot is left, and the next one that comes back", async () => {
  await start();
  await dispatch({ type: "select", id: "here" });
  await send({ kind: "bot.deleted", botId: "away" });
  await send({ kind: "bot.deleted", botId: "here" });
  expect(store.state.bots.map((bot) => bot.id)).toEqual(["hidden"]);
  expect(store.state.selectedId).toBe("");
  await send({ kind: "bot", bot: bots[0] });
  expect(store.state.selectedId).toBe("away");
});

it("does not land on a hidden bot", async () => {
  await start();
  await dispatch({ type: "select", id: "desk" });
  await send({ kind: "bot.deleted", botId: "away" });
  await send({ kind: "group.deleted", groupId: "desk" });
  expect(store.state.selectedId).toBe("here");
});

it("says nothing about a chat that is not open, or one deleted here", async () => {
  await start();
  await dispatch({ type: "select", id: "here" });
  await send({ kind: "bot.deleted", botId: "away" });
  await dispatch({ type: "select", id: "desk" });
  await dispatch({ type: "deleteGroup", groupId: "desk" });
  answerDelete(new Response("{}"));
  await settle();
  await send({ kind: "group.deleted", groupId: "desk" });
  expect(store.state.groups).toEqual([]);
  expect(document.body.textContent).not.toContain("no longer available");
});

it("says nothing about a bot deleted here", async () => {
  await start();
  await dispatch({ type: "select", id: "away" });
  await dispatch({ type: "deleteBot", botId: "away" });
  await send({ kind: "bot.deleted", botId: "away" });
  expect(store.state.selectedId).toBe("here");
  expect(document.body.textContent).not.toContain("no longer available");
});

it("forgets that a bot's device was gone once the bot is back and then deleted here", async () => {
  await start();
  await send({ kind: "bot.deleted", botId: "away" });
  expect(store.state.lostRows.away).toEqual({ name: "Juniper", device: "laptop-c" });
  await send({ kind: "bot", bot: { ...bots[0], deviceOffline: false } });
  await dispatch({ type: "deleteBot", botId: "away" });
  await send({ kind: "bot.deleted", botId: "away" });
  expect(store.state.bots.map((bot) => bot.id)).not.toContain("away");
  expect(store.state.lostRows.away).toBeUndefined();
});

it.each<MobileSheet>([{ kind: "profile", id: "away" }, { kind: "computer", botId: "away" }, { kind: "routines", botId: "away" }])("closes the phone's $kind sheet of a bot whose device is gone", async (sheet) => {
  await start(sheet);
  expect(closed).not.toHaveBeenCalled();
  await send({ kind: "bot.deleted", botId: "away" });
  expect(closed).toHaveBeenCalled();
  expect(ownerGone.mock.calls).toEqual([["away"]]);
});
