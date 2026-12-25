// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { shopping } from "../../../../../../packages/shared/cards/shopping";
import type { CardItem } from "../view";
import { Card, Detail } from ".";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const product = (index: number) => ({ title: `Pack ${index}`, url: `https://shop.example/pack-${index}`, store: "Shop", price: { amount: 10 + index, currency: "USD" } });
const cardOf = (count: number) => shopping.parse({ source: { name: "shop.example", url: "https://shop.example" }, products: Array.from({ length: count }, (_, index) => product(index)) }, 1);

let root: Root;
let opened: CardItem[];
let sent: string[];

const button = (words: string) => [...document.querySelectorAll("button")].find((one) => one.textContent!.includes(words))!;

function show(count: number, opens: boolean) {
  act(() => root.render(createElement(Card, { card: cardOf(count), openItem: (item) => { opened.push(item); return opens; }, sendAsPerson: (text) => sent.push(text) })));
}

beforeEach(() => {
  setLocale("en");
  opened = [];
  sent = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

it.each([1, 2, 4, 12])("opens the product a person clicks, among %i", (count) => {
  show(count, true);
  act(() => button("Pack 0").click());
  expect(opened).toEqual([{ id: "0", name: "Pack 0", url: "https://shop.example/pack-0" }]);
});

it("asks the bot to buy the only product, with its price and page", () => {
  show(1, true);
  act(() => button("Buy now").click());
  expect(sent).toEqual(["Buy the Pack 0 from Shop for $10.00\nhttps://shop.example/pack-0"]);
  expect(opened).toEqual([]);
});

it("shows the first five of twelve, and opens all of them beside the chat", () => {
  show(12, true);
  expect(document.body.textContent).toContain("Pack 4");
  expect(document.body.textContent).not.toContain("Pack 5");
  act(() => button("See all 12").click());
  expect(opened).toEqual([{ id: "all", name: "See all 12" }]);
  expect(document.body.textContent).not.toContain("Pack 5");
});

it("unfolds the rest in the card where nothing can open beside the chat", () => {
  show(12, false);
  act(() => button("See all 12").click());
  expect(document.body.textContent).toContain("Pack 11");
  expect(document.body.textContent).not.toContain("See all 12");
});

it("lists every product in the tab, opens the one picked and goes back to the list", () => {
  act(() => root.render(createElement(Detail, { card: cardOf(12), itemId: "all", sendAsPerson: (text) => sent.push(text) })));
  expect(document.body.textContent).toContain("Pack 11");
  act(() => button("Pack 7").click());
  act(() => button("Buy now").click());
  expect(sent).toEqual(["Buy the Pack 7 from Shop for $17.00\nhttps://shop.example/pack-7"]);
  act(() => button("Back to all products").click());
  expect(document.body.textContent).toContain("Pack 11");
});
