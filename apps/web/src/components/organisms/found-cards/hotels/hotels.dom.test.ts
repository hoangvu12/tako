// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { hotels } from "../../../../../../../packages/shared/cards/hotels";
import type { CardItem } from "@/components/organisms/found-cards/view";
import { Card, Detail } from ".";
import { size } from "./size";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOUR = 3_600_000;
const hotel = (index: number) => ({ name: `Hotel ${index}`, url: `https://stay.example/hotel-${index}`, per_night: { amount: 100 + index, currency: "USD" }, rating: { value: 4.5 } });
const cardOf = (count: number, readHoursAgo = 0, more: Record<string, unknown> = {}, each: Record<string, unknown> = {}) => hotels.parse({
  source: { name: "stay.example", url: "https://stay.example", read_at: new Date(Date.now() - readHoursAgo * HOUR).toISOString() },
  place: "Lisbon", check_in: "2027-01-10", check_out: "2027-01-13", adults: 2,
  hotels: Array.from({ length: count }, (_, index) => ({ ...hotel(index), ...each })), ...more,
}, Date.now());

let root: Root;
let opened: CardItem[];
let sent: string[];

const seen = () => document.body.textContent!.replace(/\s/gu, " ");
const button = (words: string) => [...document.querySelectorAll("button")].find((one) => one.textContent!.includes(words))!;

function Shown({ card, opens, room }: { card: ReturnType<typeof hotels.parse>; opens: boolean; room: number }) {
  const [unfolded, setUnfolded] = useState(false);
  return createElement(Card, { card, layout: size(card, room), unfolded, unfold: () => setUnfolded(true), openItem: (item) => { opened.push(item); return opens; }, sendAsPerson: (text) => sent.push(text) });
}

function show(card: ReturnType<typeof hotels.parse>, opens = true, room = 712) {
  act(() => root.render(createElement(Shown, { card, opens, room })));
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

it.each([[1, 0], [3, 2], [7, 3]])("opens the hotel a person clicks, among %i", (count, index) => {
  show(cardOf(count));
  act(() => button(`Hotel ${index}`).click());
  expect(opened).toEqual([{ id: String(index), name: `Hotel ${index}`, url: `https://stay.example/hotel-${index}` }]);
});

it("says the place, the nights and the guests once above the hotels, and leaves the place out where the chat is narrow", () => {
  show(cardOf(3));
  expect(seen()).toContain("Lisbon · Jan 10 – 13 · 2 adults");
  show(cardOf(3), true, 400);
  expect(seen()).not.toContain("Lisbon");
  expect(seen()).toContain("Jan 10 – 13 · 2 adults");
});

it("names a hotel's part of town under it, but not the town the line above already names", () => {
  show(cardOf(2, 0, {}, { place: "Alfama" }));
  expect(seen()).toContain("Alfama");
  show(cardOf(2, 0, { check_in: undefined, check_out: undefined, adults: undefined }, { place: "Lisbon" }));
  expect(seen().match(/Lisbon/g)).toHaveLength(1);
});

it("shows four of seven, and the rest in the card where nothing can open beside the chat", () => {
  show(cardOf(7), false);
  expect(seen()).not.toContain("Hotel 4");
  act(() => button("See all 7").click());
  expect(opened).toEqual([{ id: "all", name: "Hotels near Lisbon" }]);
  expect(seen()).toContain("Hotel 6");
});

const AT = { lat: 38.71, lon: -9.14 };
const apart = (index: number) => ({ lat: AT.lat + (index % 2) / 20, lon: AT.lon + Math.floor(index / 2) / 20 });
const pin = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);

it("offers the map only when a hotel has a position", () => {
  show(cardOf(3));
  expect(document.querySelector('button[aria-label="Show map"]')).toBeNull();
  show(cardOf(3, 0, { hotels: [{ ...hotel(0), position: AT }, hotel(1)] }));
  expect(document.querySelector('button[aria-label="Show map"]')).not.toBeNull();
});

it("puts every hotel on the map's row and a price where each one with a position is, then goes back to four", () => {
  const listed = Array.from({ length: 7 }, (_, index) => ({ ...hotel(index), ...(index === 6 ? {} : { position: apart(index) }), ...(index === 5 ? { sold_out: true } : {}) }));
  show(cardOf(0, 0, { hotels: listed }));
  act(() => document.querySelector<HTMLButtonElement>('button[aria-label="Show map"]')!.click());
  expect(seen()).toContain("7 hotels");
  expect(button("See all 7")).toBeUndefined();
  expect(pin("Hotel 4")!.textContent).toBe("$104");
  expect(pin("Hotel 5")!.textContent).toBe("Not available");
  expect(pin("Hotel 6")).toBeNull();
  act(() => button("Hotel 6").click());
  expect(opened).toEqual([{ id: "6", name: "Hotel 6", url: "https://stay.example/hotel-6" }]);
  act(() => document.querySelector<HTMLButtonElement>('button[aria-label="Show grid"]')!.click());
  expect(seen()).not.toContain("Hotel 4");
  expect(button("See all 7")).toBeDefined();
});

it("moves to a hotel's tile from its price on the map without opening the hotel", () => {
  show(cardOf(0, 0, { hotels: [0, 1, 2].map((index) => ({ ...hotel(index), position: apart(index) })) }));
  act(() => document.querySelector<HTMLButtonElement>('button[aria-label="Show map"]')!.click());
  act(() => pin("Hotel 1")!.click());
  expect(document.activeElement).toBe(button("$101/night"));
  expect(opened).toEqual([]);
});

it("writes a whole price without cents, and Not available for a hotel with no room left", () => {
  show(cardOf(2));
  expect(seen()).toContain("$100/night");
  show(cardOf(2, 0, {}, { sold_out: true }));
  expect(seen()).toContain("Not available");
  expect(seen()).not.toContain("$100");
});

it("offers Book for the only hotel unless it has no room left", () => {
  show(cardOf(1));
  expect(button("Book")).toBeDefined();
  show(cardOf(1, 0, {}, { sold_out: true }));
  expect(button("Book")).toBeUndefined();
});

it("asks the bot to read old prices again", () => {
  show(cardOf(3));
  expect(button("Refresh prices")).toBeUndefined();
  show(cardOf(3, 3));
  act(() => button("Refresh prices").click());
  expect(sent).toEqual(["Refresh these hotel prices"]);
});

it("shows the one hotel as a short row with its nights, and says when its price is old or its rooms are gone", () => {
  show(cardOf(1, 0, { compact: true }));
  expect(seen()).toContain("Sun, Jan 10 – Wed, Jan 13 · 3 nights");
  act(() => button("Hotel 0").click());
  expect(opened).toEqual([{ id: "0", name: "Hotel 0", url: "https://stay.example/hotel-0" }]);
  show(cardOf(1, 3, { compact: true }));
  expect(seen()).toContain("These prices may have changed");
  show(cardOf(1, 0, { compact: true }, { sold_out: true }));
  expect(seen()).toContain("No rooms left for these dates");
});

it("lists every hotel in the tab, opens the one picked with its stay, and goes back", () => {
  act(() => root.render(createElement(Detail, { card: cardOf(7), itemId: "all" })));
  act(() => button("Hotel 5").click());
  for (const words of ["$105/night", "Jan 10 – 13 · 3 nights", "2 adults"]) expect(seen()).toContain(words);
  act(() => button("Back to all hotels").click());
  expect(seen()).toContain("Hotel 6");
});
