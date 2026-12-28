import { act, createElement, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { vi } from "vite-plus/test";
import { FailedReplyCard } from "@/components/organisms/chat/FailedReplyCard";
import { trailingRows } from "@/lib/failed-reply";
import { BotEditorStore, initialState, type AppState, type Bot, type InstanceInfo, type Message } from "@/state/store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal("fetch", () => new Promise(() => {}));

export const fixture = { dispatch: vi.fn(), bots: [] as Bot[], instances: [] as InstanceInfo[] };

let root: ReturnType<typeof createRoot> | null = null;
export async function mount(element: ReactNode) {
  document.body.innerHTML = "";
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await rerender(element);
}

export async function rerender(element: ReactNode) {
  const state = { ...initialState, config: {}, instances: fixture.instances, bots: fixture.bots } as AppState;
  const value = { state, dispatch: fixture.dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root!.render(createElement(BotEditorStore, { value, children: element })));
}

export async function unmount() {
  await act(async () => root?.unmount());
  root = null;
}

export async function showFailedReply(messages: Message[], props: Partial<ComponentProps<typeof FailedReplyCard>> = {}) {
  await mount(createElement(FailedReplyCard, { rows: trailingRows(messages), botId: fixture.bots[0]!.id, threadId: "main", ...props }));
  return [...document.querySelectorAll<HTMLButtonElement>("[data-notice-tone] button:not([aria-label])")];
}
