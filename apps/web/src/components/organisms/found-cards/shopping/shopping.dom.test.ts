// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { shopping } from "../../../../../../../packages/shared/cards/shopping";
import type { CardItem } from "@/components/organisms/found-cards/view";
import { Card, Detail } from ".";
import { size } from "./size";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const product = (index: number) => ({ title: `Pack ${index}`, url: `https://shop.example/pack-${index}`, store: "Shop", price: { amount: 10 + index, currency: "USD" } });
const cardOf = (count: number) => shopping.parse({ source: { name: "shop.example", url: "https://shop.example" }, products: Array.from({ length: count }, (_, index) => product(index)) }, 1);

let root: Root;
let opened: CardItem[];
let sent: string[];

const button = (words: string) => [...document.querySelectorAll("button")].find((one) => one.textContent!.includes(words))!;

function Shown({ count, opens, canWrite }: { count: number; opens: boolean; canWrite: boolean }) {
  const [unfolded, setUnfolded] = useState(false);
  const card = cardOf(count);
  return createElement(Card, { card, layout: size(card, 700), unfolded, unfold: () => setUnfolded(true), openItem: (item) => { opened.push(item); return opens; }, sendAsPerson: canWrite ? (text) => sent.push(text) : undefined });
}

function show(count: number, opens: boolean, canWrite = true) {
  act(() => root.render(createElement(Shown, { count, opens, canWrite })));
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

it.each([[1, 0], [2, 1], [4, 2], [12, 3]])("opens the product a person clicks, among %i", (count, index) => {
  show(count, true);
  act(() => button(`Pack ${index}`).click());
  expect(opened).toEqual([{ id: String(index), name: `Pack ${index}`, url: `https://shop.example/pack-${index}` }]);
});

it("asks the bot to buy the only product, with its price and page", () => {
  show(1, true);
  act(() => button("Buy now").click());
  expect(sent).toEqual(["Buy the Pack 0 from Shop for $10.00\nhttps://shop.example/pack-0"]);
  expect(opened).toEqual([]);
});

it("sends nothing from Buy now where the person cannot write", () => {
  show(1, true, false);
  act(() => button("Buy now").click());
  expect(sent).toEqual([]);
  expect(button("Buy now").disabled).toBe(true);
});

it("offers to say when a sold-out product is back, in place of buying it", () => {
  const card = shopping.parse({ source: { name: "shop.example", url: "https://shop.example" }, products: [{ ...product(0), sold_out: true }] }, 1);
  act(() => root.render(createElement(Card, { card, layout: size(card, 700), unfolded: false, unfold: () => {}, openItem: () => true, sendAsPerson: (text) => sent.push(text) })));
  expect(document.body.textContent).not.toContain("Buy now");
  act(() => button("Notify me").click());
  expect(sent).toEqual(["Tell me when the Pack 0 is back in stock at Shop.\nhttps://shop.example/pack-0"]);
});

it("takes the whole room on a phone, and four fifths of a wide chat", () => {
  expect(size(cardOf(12), 288).width).toBe(288);
  expect(size(cardOf(12), 358).width).toBe(358);
  expect(size(cardOf(12), 500).width).toBe(400);
});

it("shows no crossed-out old price when the saving rounds to nothing", () => {
  const sale = (was: number) => shopping.parse({ source: { name: "shop.example", url: "https://shop.example" }, products: [{ ...product(0), old_price: { amount: was, currency: "USD" } }] }, 1);
  act(() => root.render(createElement(Detail, { card: sale(10.01), itemId: "0" })));
  expect(document.body.textContent).not.toContain("$10.01");
  act(() => root.render(createElement(Detail, { card: sale(12), itemId: "0" })));
  expect(document.body.textContent).toContain("$12.00");
});

it("stops asking for a photo that failed, and asks again at its new address", () => {
  const pictured = (photo: string) => shopping.parse({ source: { name: "shop.example", url: "https://shop.example" }, products: [{ ...product(0), photo }] }, 1);
  const asked = () => [...new Set([...document.getElementsByTagName("img")].map((image) => image.src))].filter((address) => address.startsWith("https://shop.example/"));
  act(() => root.render(createElement(Detail, { card: pictured("https://shop.example/gone.jpg"), itemId: "0" })));
  expect(asked()).toEqual(["https://shop.example/gone.jpg"]);
  act(() => { for (const image of document.getElementsByTagName("img")) image.dispatchEvent(new Event("error")); });
  expect(asked()).toEqual([]);
  act(() => root.render(createElement(Detail, { card: pictured("https://shop.example/new.jpg"), itemId: "0" })));
  expect(asked()).toEqual(["https://shop.example/new.jpg"]);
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
