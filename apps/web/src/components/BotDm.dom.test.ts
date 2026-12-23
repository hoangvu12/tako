// @vitest-environment happy-dom
import { createElement, useMemo, useReducer } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { botWork } from "../../../../scripts/testing/fixtures/bot-work";
import type { AppState, InstanceInfo } from "@/state/store";

const { ChatView } = await import("./ChatView");
const { RightSide } = await import("./right-side/RightSide");
const { DmScreen } = await import("@/mobile/DmScreen");
const { BotEditorStore, initialState, reducer } = await import("@/state/store");
const { emptyRightSide } = await import("@/state/right-side");

const work = botWork(Date.UTC(2026, 11, 23, 12));
const failing = new Set<string>();
const page = (url: string) => {
  const threadId = decodeURIComponent(/\/api\/threads\/([^/]+)\/messages/.exec(url)?.[1] ?? "");
  if (failing.has(threadId)) return new Response(JSON.stringify({ error: "busy" }), { status: 500, headers: { "content-type": "application/json" } });
  return new Response(JSON.stringify({ messages: work.transcripts[threadId] ?? [], hasMore: false }), { headers: { "content-type": "application/json" } });
};

function App({ phone }: { phone: boolean }) {
  const first: AppState = {
    ...initialState, hydrated: true, connected: true, selectedId: "otto", rightSide: phone ? null : emptyRightSide,
    bots: work.bots.map((bot) => ({ ...bot, messages: work.transcripts[bot.threadId] ?? [] })),
    instances: [{ instanceId: "fake", driverKind: "codex", displayName: "Fake", snapshot: { state: "available" } } as InstanceInfo],
    config: { features: {} } as AppState["config"],
  };
  const [state, dispatch] = useReducer(reducer, first);
  const value = useMemo(() => ({ state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }), [state]);
  const bot = state.bots.find((one) => one.id === state.selectedId)!;
  return createElement(BotEditorStore, { value, children: [
    createElement("main", { key: "chat" }, createElement(ChatView, { bot })),
    phone
      ? state.dm && createElement(DmScreen, { key: "dm", dm: state.dm, onBack: () => dispatch({ type: "closeDm" }), onMessage: () => dispatch({ type: "closeDm" }) })
      : createElement("aside", { key: "side" }, createElement(RightSide, { bot, chatId: bot.id })),
  ] });
}

let root: Root;
let screen: HTMLElement;
let landedOn: string[];
beforeEach(() => {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => page(String(input)));
  landedOn = [];
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) { landedOn.push(this.textContent ?? ""); });
  screen = document.createElement("div");
  document.body.append(screen);
  root = createRoot(screen);
});
afterEach(() => {
  failing.clear();
  root.unmount();
  screen.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function until<Found>(find: () => Found | null | undefined | false): Promise<Found> {
  for (let tries = 0; tries < 200; tries++) {
    const found = find();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("never showed");
}

async function openFromLine(phone: boolean): Promise<HTMLElement> {
  flushSync(() => root.render(createElement(App, { phone })));
  const line = await until(() => [...screen.querySelectorAll<HTMLButtonElement>("main button")].find((button) => button.textContent === "Juno replied"));
  flushSync(() => line.click());
  const dm = await until(() => screen.querySelector<HTMLElement>("[data-bot-dm]"));
  await until(() => dm.textContent?.includes("Summarize the meeting of this morning"));
  return dm;
}

describe.each([["beside the chat", false], ["on a phone", true]])("the conversation of two bots %s", (_where, phone) => {
  it("opens from the line of a request, at that request, with what both bots and the person said", async () => {
    const dm = await openFromLine(phone);
    await until(() => landedOn.length > 0);
    expect(landedOn.at(-1)).toContain("Summarize the meeting of this morning");
    await until(() => dm.textContent?.includes("Which shops around here sell the blue paint?"));
    expect(dm.textContent).toContain("Only the start page and the prices.");
    const persons = [...dm.querySelectorAll("[data-dm-said='person']")].map((one) => one.textContent);
    expect(persons).toEqual([expect.stringMatching(/^YouOnly the one by the station, please\. The other one is closed on Mondays\.opening-hours/)]);
  });

  it("has no message box, and a button to each bot's own chat instead", async () => {
    const dm = await openFromLine(phone);
    const boxes = [...dm.querySelectorAll("textarea, [contenteditable='true'], [role='textbox']")].map((box) => box.getAttribute("aria-label") ?? box.getAttribute("placeholder"));
    expect(boxes.filter((label) => label?.startsWith("Message"))).toEqual([]);
    expect([...screen.querySelectorAll("main textarea")].map((box) => box.getAttribute("aria-label"))).toEqual(["Message Otto"]);
    expect([...dm.querySelectorAll("[data-dm-message] button")].map((button) => button.textContent)).toEqual(["Message Juno", "Message Otto"]);
  });
});

describe("in the conversation of two bots", () => {
  it("puts the asking bot's name over its open question, as over a message", async () => {
    const dm = await openFromLine(false);
    const question = await until(() => [...dm.querySelectorAll<HTMLElement>("[data-mid]")].find((row) => row.dataset.mid === "room-question"));
    expect(question.textContent?.startsWith("Juno")).toBe(true);
  });

  it("says when some messages couldn't be loaded, and loads them on Retry", async () => {
    failing.add("juno-before");
    const dm = await openFromLine(false);
    const note = await until(() => dm.querySelector<HTMLElement>("[data-dm-load-failed]"));
    expect(note.textContent).toBe("Couldn't load all messages.Retry");
    expect(dm.textContent).not.toContain("blue paint");
    failing.clear();
    flushSync(() => note.querySelector("button")!.click());
    await until(() => dm.textContent?.includes("Which shops around here sell the blue paint?"));
    expect(dm.querySelector("[data-dm-load-failed]")).toBeNull();
  });
});
