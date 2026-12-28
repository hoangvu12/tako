// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState } from "@/state/store";
import type { BotFilesReport } from "../../../../../../packages/shared/storage-api";
import { control, holdEveryRequest, offers, press, type Asked } from "@/components/organisms/skills/testing/skills-screen";
import { StoragePane } from "./StoragePane";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KNOWN = "GET /api/storage/bot-files?read=known", NOW = "GET /api/storage/bot-files?read=now", ATTACHMENTS = "GET /api/attachment-storage";
const CLEAN = "DELETE /api/storage/bot-files/nova/trip?onDevice=laptop-c";
const MB = 1024 * 1024, MINUTE = 60_000;
const store = { state: initialState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
const chat = (chatId: string, bytes: number) => ({ chatId, title: chatId, lastUsedAt: 1, contents: { bytes, items: [], otherCount: 0, otherBytes: 0 } });
const files = (chats: ReturnType<typeof chat>[], measuring = false): BotFilesReport => ({
  folder: "/here", measuring, bots: [{ botId: "nova", name: "Nova", device: { id: "laptop-c", name: "laptop-c" }, ownFolder: null, chats }],
});

let root: Root, asked: Asked[];
beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers();
  forgetAnswers();
  localStorage.clear();
  asked = holdEveryRequest();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const open = () => act(async () => root.render(createElement(BotEditorStore, { value: store, children: createElement(StoragePane) })));
const leave = () => act(async () => root.render(null));
const sent = (to: string) => asked.filter((one) => one.to === to);
const reply = async (to: string, body: object, status = 200) => { sent(to).at(-1)!.reply(body, status); await pass(0); };
const text = () => document.body.textContent!;
async function click(name: string | RegExp): Promise<void> {
  await act(async () => { await press(name); });
  await pass(0);
}
async function openMeasured(...chats: ReturnType<typeof chat>[]): Promise<void> {
  await open();
  await reply(KNOWN, files(chats));
  await reply(ATTACHMENTS, { usedBytes: 3 * MB, maxBytes: 1024 * MB });
}
async function cleanTrip(): Promise<void> {
  await click(/^Nova/);
  await click("Clean up trip");
  await click(/^Delete/);
}

it("keeps asking while the folders are measured, and asks nothing when opened again", async () => {
  await open();
  await reply(KNOWN, files([chat("trip", 1 * MB)], true));
  expect(text()).toContain("1 MB");
  await reply(NOW, files([chat("trip", 2 * MB)], true));
  await pass(1_500);
  await reply(NOW, files([chat("trip", 3 * MB)]));
  expect(text()).toContain("3 MB");
  await pass(10_000);
  await leave();
  await open();
  expect(text()).toContain("3 MB");
  expect(sent(KNOWN)).toHaveLength(1);
  expect(sent(NOW)).toHaveLength(2);
});

const unmeasured = (chatId: string) => ({ ...chat(chatId, 0), contents: undefined, measuring: true });
const inOrder = (...words: string[]) => words.map((word) => ({ word, at: text().indexOf(word) })).sort((a, b) => a.at - b.at).map(({ word }) => word);

it("bots stay in their places when their sizes arrive, and the next opening starts with the biggest", async () => {
  const [nova] = files([]).bots, quill = { ...nova!, botId: "quill", name: "Quill" };
  await open();
  await reply(KNOWN, { ...files([], true), bots: [{ ...nova!, chats: [unmeasured("trip")] }, { ...quill, chats: [unmeasured("work")] }] });
  expect(inOrder("Quill", "Nova")).toEqual(["Nova", "Quill"]);
  await reply(NOW, { ...files([]), bots: [{ ...quill, chats: [chat("work", 5 * MB)] }, { ...nova!, chats: [chat("trip", 1 * MB)] }] });
  expect(text()).toContain("6 MB");
  expect(inOrder("Quill", "Nova")).toEqual(["Nova", "Quill"]);
  await leave();
  await open();
  expect(inOrder("Quill", "Nova")).toEqual(["Quill", "Nova"]);
});

it("the chats of an opened bot stay in their places when their sizes arrive", async () => {
  await open();
  await reply(KNOWN, { ...files([], true), bots: [{ ...files([]).bots[0]!, chats: [unmeasured("trip"), unmeasured("work")] }] });
  await click(/^Nova/);
  await reply(NOW, files([chat("work", 5 * MB), chat("trip", 1 * MB)]));
  expect(text()).toContain("6 MB");
  expect(inOrder("work", "trip")).toEqual(["trip", "work"]);
});

it("starts with the biggest bot when the bots are on several devices", async () => {
  const [nova] = files([chat("trip", 1 * MB)]).bots;
  await open();
  await reply(KNOWN, { ...files([]), bots: [nova, { ...nova!, botId: "quill", name: "Quill", device: { id: "desk-a", name: "desk-a" }, chats: [chat("work", 5 * MB)] }] });
  expect(inOrder("Nova", "Quill")).toEqual(["Quill", "Nova"]);
});

it("starts with the biggest bot when opened again right after a clean-up", async () => {
  const [nova] = files([chat("trip", 5 * MB), chat("notes", 1 * MB)]).bots;
  await open();
  await reply(KNOWN, { ...files([]), bots: [nova, { ...nova!, botId: "quill", name: "Quill", chats: [chat("work", 2 * MB)] }] });
  await cleanTrip();
  await reply(CLEAN, { freedBytes: 5 * MB });
  expect(inOrder("Quill", "Nova")).toEqual(["Nova", "Quill"]);
  await leave();
  await open();
  expect(inOrder("Nova", "Quill")).toEqual(["Quill", "Nova"]);
});

it("asks for the folders again when opened after a bot was deleted", async () => {
  await openMeasured(chat("trip", 5 * MB));
  await leave();
  publishLiveFrame({ kind: "bot.deleted", botId: "nova" });
  await open();
  await pass(100);
  expect(sent(NOW)).toHaveLength(1);
});

it("a cleaned folder leaves the list with the answer of the device that held it, and the sizes are asked for once more", async () => {
  await openMeasured(chat("trip", 5 * MB), chat("work", 2 * MB));
  await cleanTrip();
  expect(text()).toContain("7 MB");
  await reply(CLEAN, { freedBytes: 5 * MB });
  expect(document.querySelector('[role="status"][data-storage-status]')!.textContent).toContain("5 MB");
  expect(control("Clean up trip")).toBeUndefined();
  await pass(100);
  await reply(NOW, files([chat("work", 2 * MB)]));
  await pass(1_000);
  expect(offers("Clean up work")).toBe(true);
  expect(sent(NOW)).toHaveLength(1);
});

it("a folder that could not be cleaned says why on its own row, one that was already gone says nothing", async () => {
  await openMeasured(chat("trip", 5 * MB));
  await cleanTrip();
  await reply(CLEAN, { error: "busy", code: "working" }, 409);
  expect(document.querySelector('[data-storage-chat="trip"] [role="alert"]')!.textContent).toContain("Nova");
  await pass(100);
  await reply(NOW, files([chat("trip", 5 * MB)]));
  await click("Clean up trip");
  await click(/^Delete/);
  await reply(CLEAN, { error: "gone", code: "missing" }, 404);
  expect(document.querySelector('[role="alert"]')).toBeNull();
});

it("offers to clean up only what was measured now, not what is shown from before", async () => {
  await openMeasured(chat("trip", 5 * MB));
  await leave();
  await pass(2 * MINUTE);
  await open();
  await click(/^Nova/);
  expect(offers("Clean up trip")).toBe(false);
  await reply(NOW, files([chat("trip", 5 * MB)]));
  expect(offers("Clean up trip")).toBe(true);
});

it("an open page keeps offering to clean up, also when another device can't be reached", async () => {
  await open();
  await reply(KNOWN, { ...files([chat("trip", 5 * MB)]), missingDevices: [{ id: "desk-a", name: "desk-a" }] });
  await click(/^Nova/);
  expect(offers("Clean up trip")).toBe(true);
  await pass(2 * MINUTE);
  expect(offers("Clean up trip")).toBe(true);
});

it("left while folders were measured, offers nothing to clean up until it was asked again", async () => {
  await open();
  await reply(KNOWN, files([chat("trip", 5 * MB)], true));
  await leave();
  await pass(60 * MINUTE);
  await open();
  await click(/^Nova/);
  expect(offers("Clean up trip")).toBe(false);
  await reply(NOW, files([chat("trip", 5 * MB)], true));
  expect(offers("Clean up trip")).toBe(true);
  await pass(1_500);
  expect(offers("Clean up trip")).toBe(true);
});

it("cleared attachments show what is left from the answer itself", async () => {
  await openMeasured();
  await click("Clear attachments");
  await click("Clear now");
  await reply("POST /api/attachment-storage", { usedBytes: MB, maxBytes: 1024 * MB, removed: 4, freedBytes: 2 * MB, failed: 0 });
  expect(text()).toContain("1 MB of 1024 MB used");
  await pass(1_000);
  expect(sent(ATTACHMENTS)).toHaveLength(2);
});
