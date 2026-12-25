// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot, InstanceInfo, Message, Task } from "@/state/store";

const renders = vi.hoisted(() => ({ faces: [] as string[] }));
vi.mock("./Avatar", async (importOriginal) => ({
  ...await importOriginal<typeof import("./Avatar")>(),
  BotAvatar: ({ bot }: { bot: { name?: string } }) => {
    renders.faces.push(bot.name ?? "");
    return null;
  },
}));
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" } }, ready: true }),
}));

const { Sidebar } = await import("./Sidebar");
const { BotEditorStore, initialState, reducer } = await import("@/state/store");
const { setLocale, t } = await import("@/lib/i18n");

const HOUR = 3_600_000;
const NOW = new Date(2026, 9, 4, 12, 0).getTime();

const thread = (threadId: string, title: string, updatedAt: number): Task =>
  ({ threadId, title, createdAt: 1, updatedAt, busy: false, activity: "idle", modelSelection: { instanceId: "test", model: "m" }, approvalMode: "ask" });
const reply = (id: string, parentId: string | undefined, text: string): Message =>
  ({ id, parentId, role: "bot", kind: "text", text, at: NOW - HOUR });
const profile = (id: string, name: string, tasks: Task[], extra: Partial<Bot> = {}): Bot => ({
  id, threadId: tasks[0]!.threadId, name, title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages: [], modelSelection: { instanceId: "test", model: "m" },
  tasks, ...extra,
});

const atlasMessages = [reply("a1", undefined, "Hello"), reply("a2", "a1", "Done with the report.")];
let state: AppState = {
  ...initialState,
  connected: true,
  selectedId: "atlas",
  activeView: "chat",
  bots: [
    profile("atlas", "Atlas", [
      thread("atlas-now", "Report draft", NOW - HOUR),
      thread("atlas-earlier", "Budget check", NOW - 2 * HOUR),
      thread("atlas-old", "Old notes", NOW - 30 * 24 * HOUR),
    ], { messages: atlasMessages, activeLeafId: "a2" }),
    profile("scout", "Scout", [thread("scout-now", "Scout plan", NOW - HOUR), thread("scout-earlier", "Scout list", NOW - 3 * HOUR)]),
    profile("pepper", "Pepper", [thread("pepper-now", "Pepper notes", NOW - HOUR)]),
  ],
  instances: [{ instanceId: "test", driverKind: "codex", displayName: "Test", snapshot: { state: "available" } } as InstanceInfo],
};
const dispatch = vi.fn();
let root: Root;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
async function draw() {
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(Sidebar, { beside: 300, open: true, onClose: () => {} }) })));
  await settle();
}
async function rowsDrawnAfter(next: (current: AppState) => AppState) {
  renders.faces = [];
  state = next(state);
  await draw();
  await settle();
  return [...new Set(renders.faces)];
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(NOW);
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  setLocale("en");
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await draw();
});
afterAll(() => {
  root.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setLocale("en");
});

describe("sidebar rows", () => {
  it("draws every bot row, and no thread list for a bot with several conversations", () => {
    for (const id of ["atlas", "scout", "pepper"]) expect(document.querySelector(`[data-sidebar-bot-row="${id}"]`)).not.toBeNull();
    expect(document.querySelector("[data-sidebar-thread-row]")).toBeNull();
    expect(document.querySelector(`button[aria-label="${t("task.expandNamed", { name: "Atlas" })}"]`)).toBeNull();
  });

  it("draws no row again for a store event no row shows, and only its own row for a change to one bot", async () => {
    expect(await rowsDrawnAfter((current) => reducer(current, { type: "toggleSettings", open: true }))).toEqual([]);
    const { messages: _transcript, ...scout } = state.bots.find((bot) => bot.id === "scout")!;
    expect(await rowsDrawnAfter((current) => reducer(current, { type: "botPatched", bot: { ...scout, unread: true } }))).toEqual(["Scout"]);
  });
});
