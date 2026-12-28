// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot, InstanceInfo, Message } from "@/state/store";

vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" } }, ready: true }),
}));
vi.mock("@/components/organisms/model-picker/ModelPicker", () => ({ ModelPicker: () => null }));

const { ChatView } = await import("./ChatView");
const { BotEditorStore, initialState } = await import("@/state/store");
const { forgetStops, sendStop } = await import("@/lib/stop-turn");
const { forgetLiveReplies, noteReplyEvent } = await import("@/state/live-reply");
const { t } = await import("@/lib/i18n");
const { STATUS_EXIT_MS } = await import("./TurnPresence");
const { PERSON_STOPPED_TURN_NAME, STOPPED_TURN_NAME } = await import("../../../../../../packages/shared/client-cancel");

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  forgetStops();
  forgetLiveReplies();
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  root.unmount();
  container.remove();
  vi.unstubAllGlobals();
});

const instances = [{ instanceId: "test", driverKind: "codex", displayName: "Test", snapshot: { state: "available" } } as InstanceInfo];
const scout = (messages: Message[], busy: boolean, id = "scout", threadId = "t"): Bot => ({
  id, threadId, name: "Scout", title: "", description: "", color: "green", notifications: true, unread: false,
  busy, messages, modelSelection: { instanceId: "test", model: "m" },
  tasks: [{ threadId, title: "Poem", createdAt: 1, busy, activity: busy ? "working" : "idle", modelSelection: { instanceId: "test", model: "m" } }],
});
const draw = (bot: Bot) => {
  const state: AppState = { ...initialState, connected: true, selectedId: bot.id, bots: [bot], instances };
  const value = { state, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) })));
};
const ask: Message = { id: "u1", role: "user", kind: "text", text: "Write a 250 word poem about cheese", at: Date.now() - 2_000 };

const stopped = () => container.querySelector("[data-turn-stopped]");
const lines = () => [...container.querySelectorAll("[data-event-line]")].map((line) => line.textContent);
const said = () => [...container.querySelectorAll("[data-message-row]")].map((row) => row.textContent ?? "");
const settle = () => new Promise((done) => setTimeout(done, STATUS_EXIT_MS + 80));
const press = (threadId = "t") => sendStop(async () => ({ ok: true }), { type: "interrupt", botId: "scout", threadId }, () => {});

it("says Stopped once, quietly, as soon as the working line has left, before the server has answered", async () => {
  draw(scout([ask], true));
  expect(stopped()).toBeNull();
  press();
  draw(scout([ask], true));
  await settle();
  expect(stopped()?.textContent).toBe(t("chat.turnStopped"));
  expect(stopped()?.getAttribute("role")).toBe("status");
  draw(scout([ask, { id: "s1", role: "bot", kind: "activity", tool: { name: PERSON_STOPPED_TURN_NAME, ok: true }, at: Date.now() }], false));
  expect(stopped()).toBeNull();
  expect(lines()).toEqual([t("chat.line.youStoppedThis")]);
  expect(container.textContent).not.toContain(t("chat.turnStopped"));
});

it("keeps what the bot said before the press, and never lets in a bubble of that turn that lands after it", async () => {
  const first: Message = { id: "b1", role: "bot", kind: "text", text: "Cheese begins as milk", turnId: "turn-1", at: Date.now() - 1_000 };
  draw(scout([ask, first], true));
  press();
  draw(scout([ask, first], true));
  const late: Message = { id: "b2", role: "bot", kind: "text", text: "Then rennet sets it", turnId: "turn-1", at: Date.now() };
  draw(scout([ask, first, late], true));
  draw(scout([ask, first, late], false));
  await settle();
  expect(said().some((text) => text.includes("Cheese begins as milk"))).toBe(true);
  expect(said().some((text) => text.includes("Then rennet sets it"))).toBe(false);
  expect(stopped()).not.toBeNull();
});

it("settles the words streamed by the press as a bubble at once, and the server's copy takes its place", async () => {
  draw(scout([ask], true));
  noteReplyEvent({ eventId: "e", provider: "fake", threadId: "t", turnId: "turn-1", createdAt: "", type: "content.delta", streamKind: "assistant_text", delta: "Then rennet sets it, the curd" } as never);
  press();
  draw(scout([ask], true));
  expect(said().filter((text) => text.includes("Then rennet sets it, the curd"))).toHaveLength(1);
  draw(scout([ask, { id: "b2", role: "bot", kind: "text", text: "Then rennet sets it, the curd", at: Date.now() }], false));
  await settle();
  expect(said().filter((text) => text.includes("Then rennet sets it, the curd"))).toHaveLength(1);
  expect(container.querySelector('[data-message-row][data-arrival]')).toBeNull();
});

it("says a Stop from another window by the server's row, and keeps that line in place when the person writes again", () => {
  const stopRow: Message = { id: "s1", role: "bot", kind: "activity", tool: { name: PERSON_STOPPED_TURN_NAME, ok: true }, at: Date.now() };
  draw(scout([ask, { id: "b1", role: "bot", kind: "text", text: "Cheese, oh cheese", at: Date.now() }, stopRow], false));
  expect(lines()).toEqual([t("chat.line.youStoppedThis")]);
  draw(scout([ask, stopRow, { id: "u2", role: "user", kind: "text", text: "Go on", at: Date.now() }], false));
  expect(stopped()).toBeNull();
  expect(lines()).toEqual([t("chat.line.youStoppedThis")]);
});

it("says nothing for a turn nobody stopped", () => {
  draw(scout([ask], false));
  expect(container.textContent).not.toContain(t("chat.turnStopped"));
  draw(scout([ask, { id: "s1", role: "bot", kind: "activity", tool: { name: STOPPED_TURN_NAME, ok: true }, at: Date.now() }], false));
  expect(container.textContent).not.toContain(t("chat.turnStopped"));
});

it("still shows what a stopped bot had said when the person comes back from another chat they stopped", async () => {
  const words: Message = { id: "b1", role: "bot", kind: "text", text: "Cheese begins as milk", turnId: "turn-1", at: Date.now() - 1_000 };
  const here = scout([ask, words], false);
  const other = scout([{ ...ask, id: "u9" }], false, "mint", "t2");
  draw(here);
  press();
  draw(here);
  await new Promise((done) => setTimeout(done, 5));
  draw(other);
  press("t2");
  draw(other);
  draw(here);
  await settle();
  expect(said().some((text) => text.includes("Cheese begins as milk"))).toBe(true);
});
