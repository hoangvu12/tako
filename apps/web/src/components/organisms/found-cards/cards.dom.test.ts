// @vitest-environment happy-dom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { emptyRightSide, frontTab, savedRightSide, saveRightSide } from "@/state/right-side";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot, type Message } from "@/state/store";
import { shopping } from "../../../../../../packages/shared/cards/shopping";
import { CardTab } from "@/components/organisms/right-side/CardTab";
import { RichMessageRow } from "@/components/organisms/chat/RichMessageRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const url = "https://shop.example/pack";
const cards = shopping.parse({
  source: { name: "shop.example", url },
  products: [{ title: "City Pack", url: "https://shop.example/city" }, { title: "Packable Backpack", url, store: "Eagle Creek", price: { amount: 59, currency: "USD" }, rating: { value: 4.8, count: 6 } }],
}, 1);
const line: Message = { id: "m1", role: "bot", kind: "widget", at: 1, text: "", cards };
const scout = { id: "scout", threadId: "main", name: "Scout", messages: [line], tasks: [] } as unknown as Bot;

let root: Root;
let state: AppState;
let sent: Action[];
let opened: string[];

function App({ start }: { start: AppState }) {
  const [current, dispatch] = useReducer(reducer, start);
  state = current;
  const value = { state: current, dispatch: (action: Action) => { sent.push(action); if (action.type !== "send") dispatch(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const tab = current.rightSide ? frontTab(current.rightSide, "scout") : undefined;
  return createElement(BotEditorStore, { value, children: tab?.kind === "card"
    ? createElement(CardTab, { tab })
    : createElement(RichMessageRow, { botId: "scout", botName: "Scout", threadId: "main", message: line }) });
}

const button = (words: string) => [...document.querySelectorAll("button")].find((one) => one.textContent!.includes(words))!;
const settle = () => act(async () => { await vi.dynamicImportSettled(); });

async function show(rightSide: AppState["rightSide"], bot = scout) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(App, { start: { ...initialState, hydrated: true, bots: [bot], selectedId: "scout", rightSide } })));
  await settle();
}

beforeEach(() => {
  setLocale("en");
  sent = [];
  opened = [];
  vi.stubGlobal("open", (address: string) => { opened.push(address); return null; });
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it("opens a product beside the chat, and shows it again after a restart by reading its message", async () => {
  await show(emptyRightSide);
  await act(async () => button("Packable Backpack").click());
  await settle();
  expect(document.body.textContent).toContain("6 reviews");
  saveRightSide(state);

  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.stubGlobal("fetch", async (path: string) => Response.json(path === "/api/threads/main/messages?around=m1&limit=1" ? { messages: [line] } : {}));
  await show(savedRightSide(), { ...scout, messages: [] });
  await vi.waitFor(async () => { await settle(); expect(document.body.textContent).toContain("6 reviews"); });
  expect(document.body.textContent).toContain("$59.00");
});

it("opens the product's own page where there is no right side", async () => {
  await show(null);
  await act(async () => button("Packable Backpack").click());
  expect(opened).toEqual([url]);
});

it("asks the bot to buy, with the price on the card and the page it is sold on", async () => {
  await show(emptyRightSide);
  await act(async () => button("Packable Backpack").click());
  await settle();
  await act(async () => button("Buy now").click());
  expect(sent.at(-1)).toEqual({ type: "send", botId: "scout", threadId: "main", text: `Buy the Packable Backpack from Eagle Creek for $59.00\n${url}` });
});

it("offers no way to buy where the person cannot write", async () => {
  await show(emptyRightSide, { ...scout, deviceOffline: true });
  await act(async () => button("Packable Backpack").click());
  await settle();
  expect(document.body.textContent).toContain("6 reviews");
  expect(button("Buy now")).toBeUndefined();
});

it("says when a product's tab could not load, and loads it on the next try", async () => {
  let up = false;
  vi.stubGlobal("fetch", async (path: string) => !path.startsWith("/api/threads/main/messages") ? Response.json({})
    : up ? Response.json({ messages: [{ ...line, id: "m2" }] }) : Response.json({ error: "down" }, { status: 500 }));
  const tab = { kind: "card" as const, botId: "scout", threadId: "main", messageId: "m2", itemId: "1", name: "Packable Backpack" };
  const { rightSide } = reducer({ ...initialState, bots: [scout], selectedId: "scout", rightSide: emptyRightSide }, { type: "openTab", tab });
  await show(rightSide);
  await vi.waitFor(async () => { await settle(); expect(document.body.textContent).toContain("could not be loaded"); });
  up = true;
  await act(async () => button("Try again").click());
  await vi.waitFor(async () => { await settle(); expect(document.body.textContent).toContain("6 reviews"); });
});
