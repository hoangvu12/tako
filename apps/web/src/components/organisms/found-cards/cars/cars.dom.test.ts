// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { cars } from "../../../../../../../packages/shared/cards/cars";
import type { CardItem } from "@/components/organisms/found-cards/view";
import { Card, Detail } from ".";
import { size } from "./size";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOUR = 3_600_000;
const car = (index: number) => ({ name: `Car ${index}`, url: `https://rent.example/car-${index}`, company: index % 2 ? "Rent" : "Drive", seats: 5, per_day: { amount: 30 + index, currency: "USD" } });
const cardOf = (count: number, readHoursAgo = 0, more = {}) => cars.parse({
  source: { name: "rent.example", url: "https://rent.example", read_at: new Date(Date.now() - readHoursAgo * HOUR).toISOString() },
  cars: Array.from({ length: count }, (_, index) => car(index)), ...more,
}, Date.now());
const DESKS = cars.parse({ counters: [{ name: "Rent, Arrivals", address: "Terminal 1", phone: "+351 21 000 000", hours: ["Daily: 7 AM to midnight"] }, { name: "Drive", url: "https://drive.example/desk" }] }, 1);

let root: Root;
let opened: CardItem[];
let sent: string[];

const button = (words: string) => [...document.querySelectorAll("button")].find((one) => one.textContent!.includes(words))!;

function Shown({ card, opens, canWrite }: { card: ReturnType<typeof cars.parse>; opens: boolean; canWrite: boolean }) {
  const [unfolded, setUnfolded] = useState(false);
  return createElement(Card, { card, layout: size(card, 700), unfolded, unfold: () => setUnfolded(true), openItem: (item) => { opened.push(item); return opens; }, sendAsPerson: canWrite ? (text) => sent.push(text) : undefined });
}

function show(card: ReturnType<typeof cars.parse>, opens = true, canWrite = true) {
  act(() => root.render(createElement(Shown, { card, opens, canWrite })));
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

it.each([[1, 0], [2, 1], [4, 2], [12, 3]])("opens the car a person clicks, among %i", (count, index) => {
  show(cardOf(count));
  act(() => button(`Car ${index}`).click());
  expect(opened).toEqual([{ id: String(index), name: `Car ${index}`, url: `https://rent.example/car-${index}` }]);
});

it("opens the one car shown as a short row", () => {
  show(cardOf(1, 0, { compact: true }));
  act(() => button("Car 0").click());
  expect(opened).toEqual([{ id: "0", name: "Car 0", url: "https://rent.example/car-0" }]);
});

it("names the company under each car only when the cars come from more than one", () => {
  show(cardOf(4));
  expect(document.body.textContent).toContain("Drive");
  show(cars.parse({ cars: [0, 1, 2].map((index) => ({ ...car(index), company: "Rent", per_day: undefined })) }, 1));
  expect(document.body.textContent).not.toContain("Rent");
});

it("offers to read prices again only once they are old, and asks the bot in the person's name", () => {
  show(cardOf(4));
  expect(button("Refresh prices")).toBeUndefined();
  show(cardOf(4, 3));
  act(() => button("Refresh prices").click());
  expect(sent).toEqual(["Refresh these car rental prices"]);
});

it("cannot ask for new prices where the person cannot write", () => {
  show(cardOf(4, 3), true, false);
  act(() => button("Refresh prices").click());
  expect(sent).toEqual([]);
  expect(button("Refresh prices").disabled).toBe(true);
});

it("says on the short row that its price is old", () => {
  show(cardOf(1, 3, { compact: true }));
  expect(document.body.textContent).toContain("These prices may have changed");
});

it("shows the first five of twelve, and unfolds the rest where nothing can open beside the chat", () => {
  show(cardOf(12), false);
  expect(document.body.textContent).not.toContain("Car 5");
  act(() => button("See all 12").click());
  expect(opened).toEqual([{ id: "all", name: "Rental cars" }]);
  expect(document.body.textContent).toContain("Car 11");
});

it("opens a counter beside the chat, and shows its phone and hours in the card where nothing can open", () => {
  show(DESKS);
  act(() => button("Drive").click());
  expect(opened).toEqual([{ id: "1", name: "Drive", url: "https://drive.example/desk" }]);
  expect(document.body.textContent).not.toContain("+351 21 000 000");
  show(DESKS, false);
  act(() => button("Rent, Arrivals").click());
  expect(document.body.textContent).toContain("+351 21 000 000");
  expect(document.body.textContent).toContain("Daily: 7 AM to midnight");
});

it("lists every car in the tab, opens the one picked with what is known about it, and goes back", () => {
  act(() => root.render(createElement(Detail, { card: cardOf(12, 0, { pick_up: "2027-01-10T10:00" }), itemId: "all" })));
  act(() => button("Car 7").click());
  expect(document.body.textContent).toContain("$37/day");
  expect(document.body.textContent).toContain("Sun, Jan 10, 10:00 AM");
  act(() => button("Back to all cars").click());
  expect(document.body.textContent).toContain("Car 11");
});

it("shows a counter's address, phone and hours in the tab", () => {
  act(() => root.render(createElement(Detail, { card: DESKS, itemId: "0" })));
  for (const words of ["Rent, Arrivals", "Terminal 1", "+351 21 000 000", "Daily: 7 AM to midnight"]) expect(document.body.textContent).toContain(words);
});
