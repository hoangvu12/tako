// @vitest-environment happy-dom
import { act, createElement, useState, type ComponentProps, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import "@/testing/clear-exit-ghosts";
import { setLocale } from "@/lib/i18n";
import { publishMissedFrames } from "@/lib/live-events";
import { SearchSheet } from "@/mobile/sheets/SearchSheet";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import { ChatFindBar } from "@/components/organisms/chat/ChatFindBar";
import { CommandPalette, openCommandPalette } from "./CommandPalette";
import { SearchResults } from "@/components/organisms/sidebar/SearchResults";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const FERRY = "The ferry leaves at nine", FERN = "A fern for the hall";
const SAID = [FERRY, FERN, "Every ferry was full"];
const juniper: Bot = { id: "juniper", threadId: "thread", name: "Juniper", title: "", description: "", color: "green", modelSelection: { instanceId: "x", model: "x" }, notifications: true, unread: false,
  messages: SAID.map((text, at) => ({ id: `m${at}`, role: "bot", kind: "text", text, at: at + 1 })) };

let root: Root, asked: string[], said: string[], isAway: boolean, isOnActivePath: boolean, held: Promise<void> | null;

const withoutWhatFadesOut = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((one) => !one.closest("[data-exit-ghost]"));
const text = () => withoutWhatFadesOut("body > div").map((one) => one.textContent).join(" ");
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const untilTheAnswerIsDropped = () => wait(0);
const says = (words: string) => vi.waitFor(async () => { await wait(20); expect(text()).toContain(words); }, { timeout: 3_000 });
const reply = (words: string) => {
  const hits = said.flatMap((snippet) => {
    const matchStart = snippet.toLowerCase().indexOf(words), at = SAID.indexOf(snippet);
    return matchStart < 0 ? [] : [{ botId: "juniper", name: "Juniper", threadId: "thread", messageId: `m${at}`, role: "bot", kind: "text", at: at + 1, snippet, matchStart, matchLength: words.length, onActivePath: isOnActivePath }];
  });
  return Response.json({ hits });
};
function hold(): () => void {
  let release = () => {};
  held = new Promise((done) => { release = () => { held = null; done(); }; });
  return release;
}

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  asked = [];
  said = SAID;
  isAway = false;
  isOnActivePath = true;
  held = null;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://app");
    if (url.pathname !== "/api/search") return Response.json({});
    asked.push(url.searchParams.get("q")!);
    await held;
    return isAway ? Response.json({ error: "down" }, { status: 503 }) : reply(url.searchParams.get("q")!);
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const show = (screen: ReactElement) => act(async () => {
  const value = { state: { ...initialState, connected: true, bots: [juniper] }, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  root.render(createElement(BotEditorStore, { value, children: screen }));
});
const field = () => withoutWhatFadesOut("input")[0] as HTMLInputElement;
const type = (words: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), words);
  field().dispatchEvent(new Event("input", { bubbles: true }));
});
const press = (key: string) => act(async () => { field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });

function SidebarSearch() {
  const [query, setQuery] = useState("");
  return createElement("div", null, createElement("input", { value: query, onChange: (event) => setQuery(event.target.value) }), createElement(SearchResults, { query, onLanded() {} }));
}
const phone = (open: boolean) => createElement(SearchSheet, { sheet: { kind: "search" }, open, onClose() {}, onOpenChat() {}, onOpenSheet() {} } as unknown as ComponentProps<typeof SearchSheet>);
const palette = async () => { await show(createElement(CommandPalette)); await act(async () => openCommandPalette()); };

describe.each<[string, () => Promise<void>]>([
  ["the command palette", palette],
  ["the sidebar's search", () => show(createElement(SidebarSearch))],
  ["the phone's search", () => show(phone(true))],
])("%s", (_where, open) => {
  it("keeps the messages that still match up while more is typed, and drops the ones that don't", async () => {
    await open();
    await type("fer");
    await says(FERN);
    const release = hold();
    await type("ferr");
    expect(text()).toContain(FERRY);
    expect(text()).not.toContain(FERN);
    release();
    await vi.waitFor(async () => { await wait(20); expect(asked).toEqual(["fer", "ferr"]); });
    await says(FERRY);
  });
});

it("the command palette doesn't say nothing was found while it is still looking", async () => {
  await palette();
  const release = hold();
  await type("at nine");
  await wait(250);
  expect(text()).not.toContain("No results");
  release();
  await says(FERRY);
});

it("the phone's search shows what it found at once when it is opened again, and looks for newer messages", async () => {
  await show(phone(true));
  await type("fer");
  await says(FERN);
  await show(phone(false));
  await untilTheAnswerIsDropped();
  said = [FERRY];
  const release = hold();
  await show(phone(true));
  expect(text()).toContain(FERN);
  release();
  await vi.waitFor(async () => { await wait(20); expect(text()).not.toContain(FERN); });
  expect(text()).toContain(FERRY);
  expect(asked).toEqual(["fer", "fer"]);
});

it("nothing typed in the command palette is remembered after it closes", async () => {
  await palette();
  await type("fer");
  await says(FERN);
  await press("Escape");
  await act(async () => openCommandPalette());
  expect(text()).not.toContain(FERN);
  await type("fer");
  await says(FERN);
  expect(asked).toEqual(["fer", "fer"]);
});

describe("find in a chat", () => {
  const open = () => show(createElement(ChatFindBar, { threadId: "thread", onClose() {} }));

  it("stays at the match the person is on when the messages are looked through again after missed events", async () => {
    await open();
    await type("fer");
    await says("1 of 3");
    await press("Enter");
    await says("2 of 3");
    said = [...SAID].reverse();
    await act(async () => publishMissedFrames());
    await vi.waitFor(async () => { await wait(20); expect(asked).toEqual(["fer", "fer"]); });
    await wait(50);
    expect(text()).toContain("2 of 3");
  });

  it("tries again on Enter after a search that failed", async () => {
    await open();
    isAway = true;
    await type("fer");
    await vi.waitFor(async () => { await wait(20); expect(asked).toEqual(["fer"]); expect(text()).not.toContain("Searching"); });
    isAway = false;
    await press("Enter");
    await says("1 of 3");
  });
});

it("the sidebar's search says in the person's language that a hit is from another version of the chat", async () => {
  isOnActivePath = false;
  setLocale("de");
  await show(createElement(SidebarSearch));
  await type("fer");
  await says("Andere Version");
});
