// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Action, type Bot } from "@/state/store";
import { NotificationsSheet } from "./NotificationsSheet";
import type { SheetPageProps } from "./registry";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
afterEach(() => { act(() => root?.unmount()); root = undefined; vi.unstubAllGlobals(); document.body.innerHTML = ""; });

const nova: Bot = { id: "nova", threadId: "thread-nova", name: "Nova", title: "", description: "", color: "green",
  modelSelection: { instanceId: "fake", model: "fake" }, notifications: true, unread: true, messages: [] };
const note = (id: string, at: number) => ({ id, botId: "nova", threadId: "thread-nova", title: `Nova finished ${id}`, body: "", at, read: false });

it("opens the chat when one of its notifications is gone from the server, and marks the others as read", async () => {
  setLocale("en");
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (path) => String(path).includes("/gone/") ? new Response("{}", { status: 404 }) : new Response("{}")));
  const seen: Action[] = [], opened: string[] = [];
  const now = Date.now();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const value = { state: { ...initialState, connected: true, bots: [nova], notifications: [note("kept", now), note("gone", now - 1)] as unknown as typeof initialState.notifications },
    dispatch: (action: Action) => { seen.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root!.render(createElement(BotEditorStore, { value, children: createElement(NotificationsSheet, {
    sheet: { kind: "notifications" }, open: true, onClose() {}, onOpenChat: (id: string) => { opened.push(id); }, onOpenSheet() {} } as unknown as SheetPageProps<"notifications">) })));
  await act(async () => {
    [...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Nova finished kept"))!.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(opened).toEqual(["nova"]);
  expect(seen.filter((action) => action.type === "notificationRead")).toEqual([{ type: "notificationRead", id: "kept" }]);
});
