// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { MobileApp } from "./MobileApp";
import { PlatformContext, webPlatform } from "./platform";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const laptop = { id: "laptop-c", name: "laptop-c" };
const bot = (id: string, name: string, extra: object = {}) => ({ id, threadId: `${id}-thread`, name, title: "", description: "", notifications: true, unread: false, color: "green", modelSelection: { instanceId: "fake", model: "m" }, ...extra });
const juniper = bot("away", "Juniper", { device: laptop, deviceOffline: true }), sage = bot("here", "Sage");
const desk = { id: "desk", threadId: "desk-thread", name: "Desk", memberIds: ["away"], defaultResponder: { kind: "mentions" }, bulletin: "", unread: false, createdAt: 1, messages: [], device: laptop, deviceOffline: true };
const page = { messages: [{ id: "m1", role: "bot", kind: "text", text: "Kept here", at: 1 }], hasMore: false };

class FixtureEventSource {
  static last: FixtureEventSource;
  onmessage: ((event: { data: string; lastEventId: string }) => void) | null = null;
  constructor() { FixtureEventSource.last = this; }
  close() {}
}

let root: Root, frames: number, listed: { bots: object[]; groups: object[] };
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const send = async (frame: object) => { FixtureEventSource.last.onmessage!({ data: JSON.stringify(frame), lastEventId: `run:${frames++}` }); await settle(); };
const text = () => document.body.textContent ?? "";
const gone = (name: string) => `${name} on laptop-c is no longer available, so its chat was closed.`;
const press = async (find: (button: HTMLButtonElement) => boolean) => { await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find(find)!.click()); await settle(); };
const waitForText = (wanted: string) => vi.waitFor(async () => { await settle(); expect(text()).toContain(wanted); });
const backOnList = () => vi.waitFor(async () => { await settle(); expect(text()).not.toContain("once it's back"); }, { timeout: 3_000 });
const open = async (name: string, shows = `You can write to ${name} once it's back.`) => { await press((button) => Boolean(button.closest("[data-flip-key]")) && button.textContent!.includes(name)); await waitForText(shows); };

beforeEach(async () => {
  setLocale("en");
  localStorage.clear();
  frames = 0;
  listed = { bots: [juniper, sage], groups: [desk] };
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", async (path: string) => new Response(JSON.stringify(path.startsWith("/api/threads/") ? page
    : path.startsWith("/api/transcripts") ? { threads: [juniper, sage, desk].map(({ threadId }) => ({ threadId, ...page })) }
    : path.startsWith("/api/bots?") ? listed : path.startsWith("/api/routines") ? { routines: [], runs: [] } : path.startsWith("/api/webhooks") ? { webhooks: [], attempts: [] }
    : path.startsWith("/api/instances") ? { instances: [] } : {})));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(PlatformContext, { value: webPlatform() }, createElement(MobileApp))));
  await settle();
  await send({ kind: "hello", resumed: false, cursor: "run:0" });
  await vi.waitFor(async () => { await settle(); expect(document.querySelectorAll("[data-flip-key]").length).toBeGreaterThan(2); });
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

it.each([
  ["bot", "Juniper", { kind: "bot.deleted", botId: "away" }],
  ["group chat", "Desk", { kind: "group.deleted", groupId: "desk" }],
])("says why the open chat of a %s closed when its device is gone", async (_kind, name, frame) => {
  await open(name);
  await send(frame);
  await backOnList();
  expect(text()).toContain(gone(name));
});

it("says why when the phone finds the device gone after it was away", async () => {
  await open("Juniper");
  listed = { bots: [sage], groups: [] };
  await send({ kind: "hello", resumed: false, cursor: "run:0" });
  await backOnList();
  expect(text()).toContain(gone("Juniper"));
});

it("says nothing about a bot that wasn't open", async () => {
  await open("Sage", "Kept here");
  await send({ kind: "bot.deleted", botId: "away" });
  expect(text()).not.toContain("no longer available");
  expect(text()).toContain("Kept here");
});

it("says nothing about a bot that was only seen in the list", async () => {
  await send({ kind: "bot.deleted", botId: "away" });
  expect(text()).not.toContain("Juniper");
});
