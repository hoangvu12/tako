// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot, InstanceInfo, Message, Task } from "@/state/store";

interface Drawn { type: { name?: string } | string | null; flags: number; child: Drawn | null; sibling: Drawn | null; alternate: Drawn | null; memoizedProps: { bot?: { name: string } } | null }
// React reports every commit to the hook its developer tools install, and marks what it drew in it with the first flag
const drawn = vi.hoisted(() => {
  const rows: string[] = [];
  const DREW = 1;
  const visit = (now: Drawn, before: Drawn | null) => {
    if (now === before) return;
    if (typeof now.type === "object" || typeof now.type === "function") {
      if (now.type?.name === "BotListItem" && (!before || now.flags & DREW)) rows.push(now.memoizedProps!.bot!.name);
    }
    if (now.child === before?.child) return;
    for (let child = now.child; child; child = child.sibling) visit(child, before && child.alternate);
  };
  Object.assign(globalThis, { __REACT_DEVTOOLS_GLOBAL_HOOK__: {
    supportsFiber: true, inject: () => 1, onCommitFiberUnmount: () => {},
    onCommitFiberRoot: (_renderer: number, { current }: { current: Drawn }) => visit(current, current.alternate),
  } });
  return { rows };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" } }, ready: true }),
}));

const { Sidebar } = await import("./Sidebar");
const { BotEditorStore, initialState, reducer } = await import("@/state/store");
const { setLocale, t } = await import("@/lib/i18n");

const HOUR = 3_600_000;
const NOW = new Date(2026, 9, 4, 12, 0).getTime();

const thread = (threadId: string, title: string, updatedAt: number): Task =>
  ({ threadId, title, createdAt: 1, updatedAt, busy: false, activity: "idle", modelSelection: { instanceId: "test", model: "m" } });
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
async function draw() {
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(Sidebar, { beside: 300, open: true, onClose: () => {} }) })));
}
async function rowsDrawnAfter(next: (current: AppState) => AppState) {
  drawn.rows.length = 0;
  state = next(state);
  await draw();
  return [...drawn.rows];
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
afterAll(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setLocale("en");
});

describe("sidebar rows", () => {
  it("draws every bot row, and no thread list for a bot with several conversations", () => {
    expect(new Set(drawn.rows)).toEqual(new Set(["Atlas", "Scout", "Pepper"]));
    for (const id of ["atlas", "scout", "pepper"]) expect(document.querySelector(`[data-sidebar-bot-row="${id}"]`)).not.toBeNull();
    expect(document.querySelector("[data-sidebar-thread-row]")).toBeNull();
    expect(document.querySelector(`button[aria-label="${t("task.expandNamed", { name: "Atlas" })}"]`)).toBeNull();
  });

  it("draws no row again for a store event no row shows, and only its own row for a change to one bot", async () => {
    expect(await rowsDrawnAfter((current) => reducer(current, { type: "toggleSettings", open: true }))).toEqual([]);
    const { messages: _transcript, ...scout } = state.bots.find((bot) => bot.id === "scout")!;
    expect(await rowsDrawnAfter((current) => reducer(current, { type: "botPatched", bot: { ...scout, name: "Ranger" } }))).toEqual(["Ranger"]);
    expect(document.querySelector('[data-sidebar-bot-row="scout"]')!.textContent).toContain("Ranger");
  });
});
