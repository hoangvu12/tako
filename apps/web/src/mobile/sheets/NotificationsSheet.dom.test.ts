// @vitest-environment happy-dom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, reducer, type AppState, type Bot } from "@/state/store";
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
  const opened: string[] = [];
  const now = Date.now();
  let state!: AppState;
  const App = () => {
    const [current, dispatch] = useReducer(reducer, { ...initialState, connected: true, bots: [nova], notifications: [note("kept", now), note("gone", now - 1)] as unknown as AppState["notifications"] });
    state = current;
    return createElement(BotEditorStore, { value: { state: current, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
      children: createElement(NotificationsSheet, { sheet: { kind: "notifications" }, open: true, onClose() {}, onOpenChat: (id: string) => { opened.push(id); }, onOpenSheet() {} } as unknown as SheetPageProps<"notifications">) });
  };
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(createElement(App)));
  await act(async () => [...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Nova finished kept"))!.click());
  expect(opened).toEqual(["nova"]);
  await vi.waitFor(() => expect(state.notifications.map(({ id, read }) => [id, read])).toEqual([["kept", true], ["gone", false]]));
});
