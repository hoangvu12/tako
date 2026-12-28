// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { flights } from "../../../../../../../packages/shared/cards/flights";
import type { CardItem } from "@/components/organisms/found-cards/view";
import { Card, Detail } from ".";
import { size } from "./size";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOUR = 3_600_000;
const nonstop = (index: number) => ({
  airline: `Airline ${index}`, url: `https://fly.example/offer-${index}`, total: { amount: 400 - index * 10, currency: "USD" }, minutes: 505, fare: "Economy Light",
  segments: [{ from: "LIS", to: "JFK", depart: `2027-01-10T${10 + index}:05`, arrive: `2027-01-10T${13 + index}:30`, minutes: 505, flight: `HA ${index}` }],
});
const WITH_STOP = {
  airline: "Harbor Air", url: "https://fly.example/stop", total: { amount: 389, currency: "USD" }, minutes: 720, bags: "1 carry-on, no checked bag", refunds: "Not refundable",
  segments: [
    { from: "LIS", to: { code: "LHR", name: "Heathrow Airport" }, depart: "2027-01-10T07:35", arrive: "2027-01-10T10:20", minutes: 165, flight: "HA 501" },
    { from: "LHR", to: "JFK", depart: "2027-01-10T11:55", arrive: "2027-01-10T14:35", minutes: 460, flight: "HA 117", aircraft: "Boeing 777-200" },
  ],
};
const cardOf = (offers: unknown[], more: Record<string, unknown> = {}, readHoursAgo = 0) => flights.parse({
  source: { name: "fly.example", url: "https://fly.example", read_at: new Date(Date.now() - readHoursAgo * HOUR).toISOString() },
  from: "Lisbon", to: "New York", date: "2027-01-10", adults: 1, cabin: "Economy", offers, ...more,
}, Date.now());
const several = (count: number) => Array.from({ length: count }, (_, index) => nonstop(index));

let root: Root;
let opened: CardItem[];
let sent: string[];

const seen = () => document.body.textContent!.replace(/\s/gu, " ");
const button = (words: string) => [...document.querySelectorAll("button")].find((one) => (one.textContent! + (one.getAttribute("aria-label") ?? "")).includes(words))!;
const press = (words: string) => act(() => button(words).click());

function Shown({ card, opens, room }: { card: ReturnType<typeof flights.parse>; opens: boolean; room: number }) {
  const [unfolded, setUnfolded] = useState(false);
  return createElement(Card, { card, layout: size(card, room), unfolded, unfold: () => setUnfolded(true), openItem: (item) => { opened.push(item); return opens; }, sendAsPerson: (text) => sent.push(text) });
}

function show(card: ReturnType<typeof flights.parse>, opens = true, room = 712) {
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

it("says the trip once above the flights, and each flight's airline, fare, times, length, stops and price", () => {
  show(cardOf([nonstop(0), WITH_STOP]));
  for (const words of ["Lisbon", "New York", "Sun, Jan 10 · 1 traveler · Economy", "Airline 0", "Economy Light", "10:05 AM", "1:30 PM", "8h 25m · Nonstop", "$400.00", "12h · 1 stop · LHR", "$389.00"]) expect(seen()).toContain(words);
});

it("shows three of seven flights, and five more when asked", () => {
  show(cardOf(several(7)));
  expect(seen()).toContain("Airline 2");
  expect(seen()).not.toContain("Airline 3");
  press("More flights");
  expect(seen()).toContain("Airline 6");
  expect(button("More flights")).toBeUndefined();
});

it("lists a tab's flights in the tab's order, with its lowest price on the tab", () => {
  show(cardOf(several(4), { tabs: [{ label: "Best", offers: [1, 2, 3, 4] }, { label: "Cheapest", offers: [4, 3] }] }));
  expect(button("Cheapest").textContent).toContain("$370.00");
  expect(seen()).not.toContain("Airline 3");
  press("Cheapest");
  expect(seen()).toContain("Airline 3");
  expect(seen()).not.toContain("Airline 0");
});

it("opens a flight's details in the card: each leg, the wait between them and what the fare includes", () => {
  show(cardOf([nonstop(0), WITH_STOP]));
  expect(seen()).not.toContain("layover");
  press("Details of the Harbor Air flight at 7:35 AM");
  for (const words of ["Departing flight · Sun, Jan 10", "7:35 AM · LIS", "10:20 AM · LHR Heathrow Airport", "1h 35m layover in LHR", "Boeing 777-200 · HA 117", "1 carry-on, no checked bag", "Not refundable"]) expect(seen()).toContain(words);
  press("Details of the Harbor Air flight at 7:35 AM");
  expect(seen()).not.toContain("layover");
});

it("keeps a flight's details open while another flight's are opened", () => {
  show(cardOf([nonstop(0), WITH_STOP]));
  press("Details of the Harbor Air flight at 7:35 AM");
  press("Details of the Airline 0 flight at 10:05 AM");
  for (const words of ["1h 35m layover in LHR", "HA 0"]) expect(seen()).toContain(words);
});

it("says that prices are totals only when more than one person travels", () => {
  show(cardOf(several(2)));
  expect(seen()).not.toContain("Prices are totals");
  show(cardOf(several(2), { adults: 2, children: 1 }));
  expect(seen()).toContain("3 travelers · Economy · Prices are totals");
});

it("gives \"Prices are totals\" a line of its own on a phone, and the card the room for it", () => {
  const [alone, together] = [cardOf(several(2)), cardOf(several(2), { adults: 2, children: 1 })];
  expect(size(together, 288).height - size(alone, 288).height).toBe(20);
  expect(size(together, 712).height).toBe(size(alone, 712).height);
  show(together, true, 288);
  expect(seen()).toContain("Prices are totals");
  expect(seen()).not.toContain("· Prices are totals");
});

it("takes a round trip in two steps: the way out, then the way back, and back again", () => {
  const back = { ...nonstop(1), airline: "Return Air", segments: [{ from: "JFK", to: "LIS", depart: "2027-01-17T22:30", arrive: "2027-01-18T10:10" }] };
  show(cardOf(several(2), { return_date: "2027-01-17", returns: [back] }));
  expect(button("Book flight")).toBeUndefined();
  press("Choose returning flight");
  for (const words of ["New YorkLisbon", "Return Air", "Sun, Jan 17", "10:30 PM", "10:10 AM+1", "Book flights"]) expect(seen()).toContain(words);
  expect(seen()).not.toContain("Airline 0");
  press("Back");
  expect(seen()).toContain("Airline 0");
});

it("prices each way back as what it adds to the chosen way out, with the round trip's total beside it", () => {
  const back = (airline: string, amount: number) => ({ ...nonstop(1), airline, total: { amount, currency: "USD" }, segments: [{ from: "JFK", to: "LIS", depart: "2027-01-17T22:30", arrive: "2027-01-18T10:10" }] });
  show(cardOf(several(2), { return_date: "2027-01-17", returns: [back("Same Air", 390), back("Dearer Air", 414.5)] }));
  press("Airline 1");
  press("Choose returning flight");
  expect(button("Same Air").textContent).toContain("+$0");
  expect(button("Same Air").textContent).toContain("$390.00");
  expect(button("Dearer Air").textContent).toContain("+$24.50");
  expect(button("Dearer Air").textContent).toContain("$414.50");
});

it("keeps the tabs in sight while the way back is chosen, where they cannot be pressed", () => {
  const back = { ...nonstop(1), airline: "Return Air", segments: [{ from: "JFK", to: "LIS", depart: "2027-01-17T22:30", arrive: "2027-01-18T10:10" }] };
  show(cardOf(several(3), { return_date: "2027-01-17", returns: [back], tabs: [{ label: "Best", offers: [1, 2, 3] }, { label: "Cheapest", offers: [3, 2] }] }));
  press("Choose returning flight");
  press("Cheapest");
  expect(button("Cheapest").getAttribute("aria-disabled")).toBe("true");
  expect(seen()).toContain("Return Air");
  press("Back");
  press("Cheapest");
  expect(seen()).not.toContain("Airline 0");
});

it("shows the one flight with its total, what it cost before and its fare, and opens its full details", () => {
  show(cardOf([{ ...WITH_STOP, fare: "Economy Basic" }], { single: true, previous_total: { amount: 371, currency: "USD" } }));
  for (const words of ["$389.00", "Price changed from $371.00", "Economy Basic", "Not refundable · 1 carry-on, no checked bag", "Read on fly.example"]) expect(seen()).toContain(words);
  press("Full details");
  expect(opened).toEqual([{ id: "0", name: "Lisbon to New York" }]);
});

it("shows the one flight's legs in the card where nothing can open beside the chat", () => {
  show(cardOf([WITH_STOP], { single: true }), false, 320);
  press("Full details");
  expect(seen()).toContain("1h 35m layover in LHR");
});

it("asks the bot to read old prices again", () => {
  show(cardOf(several(2)));
  expect(button("Refresh prices")).toBeUndefined();
  show(cardOf(several(2), {}, 3));
  press("Refresh prices");
  expect(sent).toEqual(["Refresh these flight prices"]);
});

it("shows the picked flight in the tab with its legs, its price and where the price was read", () => {
  act(() => root.render(createElement(Detail, { card: cardOf([nonstop(0), WITH_STOP]), itemId: "1" })));
  for (const words of ["Harbor Air", "$389.00", "1h 35m layover in LHR", "Read on fly.example"]) expect(seen()).toContain(words);
  expect(seen()).not.toContain("Airline 0");
});
