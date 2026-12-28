// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { CHAT_MAX_H, CHAT_SHARE } from "./card-place";
import { Dock } from "./Dock";
import { REVEAL } from "./edge-intent";
import { keepHistory } from "./use-chat-history";
import { DWELL_MS } from "./use-dock-visit";
import { sentSince } from "../on-its-way";
import type { AmbientAct, AmbientBot, AmbientBridge, AmbientMessage, AmbientSnapshot, DockLayout } from "../types";
import { ambientBot as bot } from "../test-bot";

const marks = vi.hoisted(() => ({ drawn: 0 }));
vi.mock("../shared", async (original) => {
  const shared = await original<typeof import("../shared")>();
  return { ...shared, BotMark: (props: Parameters<typeof shared.BotMark>[0]) => { marks.drawn += 1; return shared.BotMark(props); } };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const msg = (id: string, from: "you" | "bot", text: string): AmbientMessage => ({ id, from, text, at: 1 });
const wait = (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const LABELS = { answer: "Answer", send: "Send", replyTo: "Reply to {name}" };
const LAYOUT: DockLayout = { surface: "dock", width: 408, height: 945, body: 853, top: 46, dock: { cell: 56, tile: 36, column: 64, open: 404, pad: 8, ear: 18, sliver: 6, margin: 28, overhang: 4 }, order: [] };

async function mount(bots: AmbientBot[]) {
  let feed: (snapshot: AmbientSnapshot) => void = () => {};
  let place: (layout: DockLayout) => void = () => {};
  const acts: AmbientAct[] = [];
  const bridge: AmbientBridge = {
    surface: "dock", onState: (cb) => { feed = cb; return () => {}; }, onLayout: (cb) => { place = cb as typeof place; return () => {}; }, pointer() {}, open() {},
    act: (next) => acts.push(next), order() {}, ready() {},
  };
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(Dock, { bridge })));
  await act(async () => place(LAYOUT));
  const show = (next: AmbientBot[]) => act(async () => feed({ lang: "en", labels: LABELS, bots: next }));
  await show(bots);
  const hover = async (id: string) => {
    if (host.querySelector(".amb-dock[data-hidden]")) {
      await act(async () => {
        document.dispatchEvent(new MouseEvent("mousemove", { clientX: 100, clientY: 470 }));
        document.dispatchEvent(new MouseEvent("mousemove", { clientX: 400, clientY: 470 }));
      });
      await wait(REVEAL.dwellMs + 40);
    }
    await act(async () => {
      host.querySelector(`[data-row="${id}"]`)!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      document.dispatchEvent(new MouseEvent("mousemove", { clientX: 400, clientY: 470 }));
    });
  };
  const card = () => host.querySelector(".amb-card")!;
  const bubbles = () => [...card().querySelectorAll(".amb-bubble-msg")].map((node) => `${node.getAttribute("data-from")}${node.hasAttribute("data-pending") ? "?" : ""}${node.hasAttribute("data-streaming") ? "~" : ""}:${node.textContent}`);
  const type = async (text: string) => {
    const input = card().querySelector<HTMLInputElement>(".amb-reply-input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => card().querySelector<HTMLFormElement>(".amb-reply")!.requestSubmit());
  };
  const press = (name: string) => act(async () => [...card().querySelectorAll("button")].find((button) => button.textContent === name)!.click());
  const answerField = () => card().querySelector<HTMLInputElement>('input[aria-label="Answer"]');
  return { host, acts, show, hover, card, bubbles, type, press, answerField, unmount: () => act(async () => root.unmount()) };
}

afterEach(() => { document.body.innerHTML = ""; });

describe("chatting from the dock", () => {
  it("shows a sent message at once and hands it over to the chat's copy even when that comes back reformatted, never both", async () => {
    const said = [msg("m1", "bot", "Paid on Saturday.")];
    const { acts, show, hover, bubbles, type, unmount } = await mount([bot("Ada", { chat: said })]);
    await hover("Ada");
    await wait(DWELL_MS + 60);
    await type("**check** the   next one");
    expect(acts.at(-1)).toMatchObject({ kind: "reply", text: "**check** the   next one" });
    expect(bubbles()).toEqual(["bot:Paid on Saturday.", "you?:**check** the   next one"]);
    const echoed = [...said, msg("m2", "you", "check the next one")];
    await show([bot("Ada", { status: "working", chat: echoed })]);
    expect(bubbles()).toEqual(["bot:Paid on Saturday.", "you:check the next one"]);
    await show([bot("Ada", { status: "talking", streaming: "It is due on", chat: echoed })]);
    expect(bubbles().at(-1)).toBe("bot~:It is due on");
    await show([bot("Ada", { status: "talking", streaming: "It is due on the 3rd.", chat: [...echoed, msg("m3", "bot", "It is due on the 3rd.")] })]);
    expect(bubbles()).toEqual(["bot:Paid on Saturday.", "you:check the next one", "bot:It is due on the 3rd."]);
    await unmount();
  });

  it("draws no mascot again while a reply streams into the card", async () => {
    const team = Array.from({ length: 27 }, (_, index) => bot(`B${index}`, { status: index % 3 ? "idle" : "working" }));
    const chat = Array.from({ length: 60 }, (_, index) => msg(`m${index}`, index % 2 ? "bot" : "you", `message ${index}`));
    const snapshot = (streaming: string) => [bot("Ada", { status: "talking", streaming, chat }), ...team.map((entry) => ({ ...entry }))];
    const { show, hover, bubbles, unmount } = await mount(snapshot(""));
    await hover("Ada");
    await wait(DWELL_MS + 60);
    marks.drawn = 0;
    let text = "";
    for (let index = 0; index < 40; index++) { text += ` word${index}`; await show(snapshot(text)); }
    expect(bubbles().at(-1)).toBe(`bot~:${text}`);
    expect(marks.drawn).toBeLessThanOrEqual(40);
    await unmount();
  });

  it("is one card from bot to bot: the words swap in place, each chat comes back where it was left, with its history", async () => {
    const long = Array.from({ length: 30 }, (_, index) => msg(`a${index}`, index % 2 ? "bot" : "you", `ada ${index}`));
    const { host, show, hover, card, bubbles, unmount } = await mount([bot("Ada", { chat: long }), bot("Rivet", { chat: [msg("r1", "bot", "Fixed.")] })]);
    await hover("Ada");
    await wait(DWELL_MS + 60);
    const page = card().querySelector(".amb-card-page")!;
    const list = card().querySelector<HTMLElement>(".amb-chat-list")!;
    let top = 0;
    Object.defineProperties(list, {
      scrollHeight: { get: () => 2000 }, clientHeight: { get: () => 500 },
      scrollTop: { get: () => top, set: (value: number) => { top = Math.max(0, Math.min(1500, value)); } },
    });
    await act(async () => { list.scrollTop = 120; list.dispatchEvent(new Event("scroll")); });
    await hover("Rivet");
    expect(card().querySelector(".amb-card-page")).toBe(page);
    expect(card().querySelector(".amb-chat-list")).toBe(list);
    expect(bubbles()).toEqual(["bot:Fixed."]);
    await show([bot("Ada", { chat: long.slice(-6).map((entry) => ({ ...entry, text: entry.text.slice(0, 3) })) }), bot("Rivet", { chat: [msg("r1", "bot", "Fixed.")] })]);
    await hover("Ada");
    expect(bubbles()).toHaveLength(30);
    expect(bubbles().at(-1)).toBe("bot:ada 29");
    expect(list.scrollTop).toBe(120);
    expect(card().querySelector<HTMLElement>(".amb-chat")!.style.maxHeight).toBe(`${Math.round(Math.min(CHAT_MAX_H, LAYOUT.height * CHAT_SHARE))}px`);
    expect(host.querySelectorAll(".amb-card")).toHaveLength(1);
    await unmount();
  });

  it("keeps the opened answer field, and the keyboard in it, through another bot's chat and a newer question", async () => {
    const asking = (requestId: string) => bot("Ada", { status: "needs-you", waits: "question", question: { threadId: "t-Ada", requestId, title: "Which one?", choices: ["The first"], custom: true } });
    const { show, hover, press, answerField, unmount } = await mount([asking("q1"), bot("Rivet")]);
    await hover("Ada");
    await wait(DWELL_MS + 60);
    expect(answerField()).toBeNull();
    await press("Answer");
    expect(document.activeElement).toBe(answerField());
    await hover("Rivet");
    await wait(600);
    await hover("Ada");
    await wait(60);
    expect(answerField()).not.toBeNull();
    expect(document.activeElement).toBe(answerField());
    await show([asking("q2"), bot("Rivet")]);
    expect(answerField()).not.toBeNull();
    expect(document.activeElement).toBe(answerField());
    await unmount();
  });

  it("opens nothing when focus comes back to a mascot with the window, only when the keyboard moves it there", async () => {
    const { host, card, unmount } = await mount([bot("Ada"), bot("Rivet")]);
    const mascot = (id: string) => host.querySelector<HTMLButtonElement>(`[data-row="${id}"] .amb-dock-bot`)!;
    await act(async () => mascot("Ada").focus());
    await wait(DWELL_MS + 60);
    expect(card().getAttribute("data-card")).toBeNull();
    expect(host.querySelector(".amb-dock")!.hasAttribute("data-hidden")).toBe(true);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      mascot("Rivet").focus();
    });
    expect(card().getAttribute("data-card")).toBe("Rivet");
    await act(async () => { window.dispatchEvent(new Event("blur")); });
    expect(document.activeElement === mascot("Rivet")).toBe(false);
    await unmount();
  });
});

describe("the card's chat, kept", () => {
  it("puts the kept older messages before the summary's newest, keeping each message's longer copy", () => {
    const kept = [msg("a", "you", "one"), msg("b", "bot", "two, in full"), msg("c", "you", "three")];
    expect(keepHistory(kept, [msg("b", "bot", "two"), msg("c", "you", "three"), msg("d", "bot", "four")]).map((entry) => entry.text)).toEqual(["one", "two, in full", "three", "four"]);
    const fresh = [msg("x", "bot", "new")];
    expect(keepHistory(kept, fresh)).toBe(fresh);
  });

  it("counts the person's messages after the one a message was sent after", () => {
    const chat = [msg("a", "you", "1"), msg("b", "bot", "2"), msg("c", "you", "3"), msg("d", "you", "4")];
    expect(sentSince(chat, "b")).toBe(2);
    expect(sentSince(chat, "d")).toBe(0);
    expect(sentSince(chat, undefined)).toBe(3);
  });
});
