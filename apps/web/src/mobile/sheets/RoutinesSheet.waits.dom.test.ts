// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import type { Routine } from "@/lib/routines";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { RoutinesSheet } from "./RoutinesSheet";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
afterEach(() => { act(() => root?.unmount()); forgetAnswers(); root = undefined; vi.unstubAllGlobals(); document.body.innerHTML = ""; });

const bot = (id: string, name: string): Bot => ({ id, threadId: `thread-${id}`, name, title: "", description: "", color: "green",
  modelSelection: { instanceId: "fake", model: "fake" }, notifications: true, unread: false, messages: [] });

async function open(botId?: string) {
  setLocale("en");
  const at = new Date();
  at.setHours(23, 59, 0, 0);
  let waits = [
    { id: "w1", botId: "scout", threadId: "thread-scout", label: "Send the summary", waitsFor: { kind: "time", at: at.getTime() }, until: at.getTime() },
    { id: "w2", botId: "atlas", threadId: "thread-atlas", label: "Check the build", waitsFor: { kind: "url_contains", url: "https://ci.example/42", text: "Passed" }, followUp: "Tell me it is green.", until: at.getTime() },
  ];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (path, init) => {
    const cancelled = init?.method === "POST" && /^\/api\/waits\/(\w+)\/cancel$/.exec(String(path));
    if (cancelled) waits = waits.filter((wait) => wait.id !== cancelled[1]);
    return new Response(JSON.stringify(path === "/api/waits" ? { waits } : {}));
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const value = { state: { ...initialState, connected: true, bots: [bot("scout", "Scout"), bot("atlas", "Atlas")], routinesLoadState: "ready" as const },
    dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root!.render(createElement(BotEditorStore, { value, children: createElement(RoutinesSheet, {
    sheet: { kind: "routines", ...(botId ? { botId } : {}) }, open: true, onClose() {}, onOpenChat() {}, onOpenSheet() {} } as unknown as Parameters<typeof RoutinesSheet>[0]) })));
  await vi.waitFor(() => expect(document.body.textContent).toContain("Send the summary"));
}

it("lists what a bot set for later beside its routines on the phone, and cancels it", async () => {
  await open("scout");
  expect(document.body.textContent).toContain("Send the summary");
  expect(document.body.textContent).toContain("11:59");
  expect(document.body.textContent).not.toContain("Check the build");
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Cancel Send the summary"]')!.click());
  await vi.waitFor(() => expect(document.body.textContent).not.toContain("Send the summary"));
});

it("stops loading when the app's own read of the routines lands first", async () => {
  setLocale("en");
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (path) => String(path).startsWith("/api/routines")
    ? new Promise<Response>(() => {}) : new Response(JSON.stringify({ waits: [] }))));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const show = (routinesLoadState: "loading" | "ready") => act(async () => root!.render(createElement(BotEditorStore, {
    value: { state: { ...initialState, connected: true, bots: [bot("scout", "Scout")], routinesLoadState }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
    children: createElement(RoutinesSheet, { sheet: { kind: "routines" }, open: true, onClose() {}, onOpenChat() {}, onOpenSheet() {} } as unknown as Parameters<typeof RoutinesSheet>[0]) })));
  await show("loading");
  expect(document.querySelector("[role='status']")).not.toBeNull();
  await show("ready");
  await vi.waitFor(() => expect(document.querySelector("[role='status']")).toBeNull());
});

it("lists every bot's from the page for all bots", async () => {
  await open();
  expect(document.body.textContent).toContain("Send the summary");
  expect(document.body.textContent).toContain("Check the build");
});

it("tells on the phone which of an archived bot's routines come back", async () => {
  setLocale("en");
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ waits: [] }))));
  const off = (id: string): Routine => ({ id, name: id, prompt: "Look.", target: "bot", botId: "scout", runOn: "here", enabled: false, durationMinutes: 30, createdAt: 1, updatedAt: 1, schedule: { type: "interval", everyMinutes: 60, anchorAt: 1 }, nextRunAt: null });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(createElement(BotEditorStore, {
    value: { state: { ...initialState, connected: true, bots: [{ ...bot("scout", "Scout"), hidden: true, pausedByArchive: ["routine:Digest"] }], routines: [off("Digest"), off("Report")], routinesLoadState: "ready" }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
    children: createElement(RoutinesSheet, { sheet: { kind: "routines" }, open: true, onClose() {}, onOpenChat() {}, onOpenSheet() {} }) })));
  const row = (name: string) => [...document.querySelectorAll("li")].find((one) => one.textContent!.includes(name))!.textContent!;
  expect(row("Digest")).toContain("Resumes when unarchived");
  expect(row("Report")).toContain("Paused");
  const switches = () => [...document.querySelectorAll<HTMLButtonElement>("[role=switch]")].map((one) => one.disabled);
  expect(switches()).toEqual([true, true]);
  await act(async () => [...document.querySelectorAll("button")].find((one) => one.textContent!.includes("Digest"))!.click());
  expect(document.querySelector("[data-routine-page]")!.textContent).toContain("Resumes when unarchived");
  expect(document.querySelector<HTMLButtonElement>("[data-routine-page] [role=switch]")!.disabled).toBe(true);
  expect([...document.querySelectorAll("button")].map((one) => one.textContent)).not.toContain("Run now");
});

it("opens one to what it waits for and what happens then", async () => {
  await open();
  await act(async () => [...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Check the build"))!.click());
  await vi.waitFor(() => expect(document.body.textContent).toContain("https://ci.example/42 to say “Passed”"));
  expect(document.body.textContent).toContain("Tell me it is green.");
});

it("says where a routine comes from when there is none, naming the bot on that bot's own page, with a button that opens its chat", async () => {
  setLocale("en");
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ waits: [] }))));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const opened: string[] = [];
  const show = (botId?: string) => act(async () => root!.render(createElement(BotEditorStore, {
    value: { state: { ...initialState, connected: true, bots: [bot("scout", "Scout"), bot("atlas", "Atlas")], routinesLoadState: "ready" as const }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
    children: createElement(RoutinesSheet, { sheet: { kind: "routines", ...(botId ? { botId } : {}) }, open: true, onClose() {}, onOpenChat: (id: string) => { opened.push(id); }, onOpenSheet() {} }) })));
  const sentence = "in the chat to do something on a schedule, or when something happens in an app.";

  await show();
  await vi.waitFor(() => expect(document.body.textContent).toContain(`No routines yetAsk a bot ${sentence}`));
  expect(document.body.textContent).not.toMatch(/like|for example|inbox/i);

  await show("atlas");
  await vi.waitFor(() => expect(document.body.textContent).toContain(`No routines yetAsk Atlas ${sentence}`));
  expect(document.body.textContent).not.toMatch(/like|for example|inbox/i);
  const ask = [...document.querySelectorAll("button")].find((button) => button.textContent === "Ask Atlas")!;
  await act(async () => ask.click());
  expect(opened).toEqual(["atlas"]);
});
