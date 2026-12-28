// @vitest-environment happy-dom
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { ChatBusy, MessageActions } from "@/components/organisms/chat/MessageActions";
import { ReactAction } from "@/components/organisms/chat/Reactions";
import { BotEditorStore, initialState, type Message } from "@/state/store";
import { HOLD_MS } from "./ContextMenu";
import { MessageHold } from "./MessageHold";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message: Message = { id: "m1", at: 1, role: "bot", kind: "text", text: "Shall I send it?" };
const store = { state: initialState, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
const server = vi.fn(async (_path: string, _init?: RequestInit) => new Response("{}", { headers: { "content-type": "application/json" } }));
const pin = vi.fn();
const reply = vi.fn();
let host: HTMLDivElement;
let root: Root;

function Chat({ busy }: { busy: boolean }) {
  const chat = useRef<HTMLDivElement>(null);
  const menu = [
    { key: "truncate", label: "Delete from here", idleOnly: true, onSelect() {} },
    { key: "pin", label: "Pin message", onSelect: pin },
    { key: "speak", label: "Read aloud", note: "Needs a voice key", disabled: true, onSelect() {} },
  ];
  return createElement(ChatBusy, { busy }, createElement("div", { ref: chat, "data-mobile-chat": "" },
    createElement("div", { "data-message-row": "" },
      createElement("div", { "data-chat-bubble": "" }, message.text),
      createElement(MessageActions, { side: "bot", at: 1, menu },
        createElement("button", { type: "button", "aria-label": "Reply", onClick: reply }),
        createElement(ReactAction, { threadId: "t1", message }))),
    createElement(MessageHold, { rootRef: chat })));
}

async function hold(busy = false) {
  await act(async () => root.render(createElement(BotEditorStore, { value: store, children: createElement(Chat, { busy }) })));
  const bubble = host.querySelector("[data-chat-bubble]")!;
  await act(async () => {
    bubble.dispatchEvent(Object.assign(new Event("touchstart", { bubbles: true }), { touches: [{ clientX: 10, clientY: 10 }] }));
    vi.advanceTimersByTime(HOLD_MS + 20);
  });
}
const offered = (words: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => !host.contains(button) && (button.textContent === words || button.getAttribute("aria-label") === words));
const choose = (words: string) => act(async () => {
  offered(words)!.click();
  vi.advanceTimersByTime(1_000);
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal("fetch", server);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("offers a held message's buttons and menu, and runs the one chosen", async () => {
  await hold();
  expect(offered("Delete from here")).toBeDefined();
  expect(offered("Read aloud · Needs a voice key")!.disabled).toBe(true);
  await choose("Pin message");
  expect(pin).toHaveBeenCalledOnce();
  await hold();
  await choose("Reply");
  expect(reply).toHaveBeenCalledOnce();
});

it("leaves out what only works between turns while the bot works", async () => {
  await hold(true);
  expect(offered("Pin message")).toBeDefined();
  expect(offered("Delete from here")).toBeUndefined();
});

it("sends the reaction chosen on a held message", async () => {
  await hold();
  await choose("Heart");
  const sent = server.mock.calls.filter(([path]) => String(path).endsWith("/api/threads/t1/messages/m1/reactions"));
  expect(sent.map(([, init]) => JSON.parse(String(init!.body)))).toEqual([{ emoji: "❤️", on: true }]);
});
