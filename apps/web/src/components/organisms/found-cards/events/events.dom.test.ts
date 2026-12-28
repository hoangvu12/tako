// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { events } from "../../../../../../../packages/shared/cards/events";
import type { CardItem } from "@/components/organisms/found-cards/view";
import { Card, Detail } from ".";
import { size } from "./size";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.UTC(2026, 11, 26, 0, 40);
const AGENDA = { name: "Agenda Cultural de Lisboa", url: "https://www.agendalx.pt/" };
const page = (name: string) => `https://www.agendalx.pt/events/event/${name}/`;
const CONCERT = { name: "Luca Argel e Jhon Douglas", url: page("luca-argel"), category: "music", date: "2026-12-26", time: "21:30", venue: "Casa Capitão", price: { amount: 16.5, currency: "EUR" } };
const STREET_PARTY = { name: "Viva 2007!", url: page("viva-2007"), date: "2026-12-31", venue: "Praça do Comércio", price: { amount: 0, currency: "EUR" } };
const EXHIBITION = { name: "Júlio Pomar: Equus", url: page("equus"), date: "2026-09-18", end_date: "2026-12-27", venue: "Panteão Nacional" };
const FILM = { name: "Sozinho em casa", url: page("sozinho-em-casa"), category: "film", date: "2026-12-30", time: "10:00", venue: "Cinemateca Portuguesa" };

let root: Root;
let opened: CardItem[];

const cardOf = (listed: unknown[]) => events.parse({ source: AGENDA, events: listed }, NOW);
const button = (words: string) => [...document.querySelectorAll("button")].find((one) => one.textContent!.includes(words))!;
const text = () => document.body.textContent!;

function show(card: ReturnType<typeof cardOf>, room = 712) {
  const layout = size(card, room);
  act(() => root.render(createElement(Card, { card, layout, unfolded: false, unfold: () => {}, openItem: (item) => { opened.push(item); return true; } })));
  return layout;
}

beforeEach(() => {
  setLocale("en");
  opened = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

it("draws listings on tiles of the measured size, as wide as the chat lets them be", () => {
  expect(size(cardOf([CONCERT, STREET_PARTY, EXHIBITION]), 712)).toMatchObject({ width: 712, height: 257.5 });
  expect(size(cardOf([CONCERT]), 712)).toMatchObject({ width: 712, height: 257.5 });
  expect(size(cardOf([CONCERT, STREET_PARTY]), 206)).toMatchObject({ width: 206, height: 218.5 });
});

it("draws a card of only films as posters, and a film among other things as a listing", () => {
  expect(size(cardOf([FILM, { ...FILM, name: "Raposa manhosa" }]), 712)).toMatchObject({ width: 712, height: 426 });
  expect(size(cardOf([FILM, CONCERT]), 712)).toMatchObject({ width: 712, height: 257.5 });
});

it("says when and where each one is, what it costs, and who lists it", () => {
  show(cardOf([CONCERT, STREET_PARTY, EXHIBITION]));
  expect(text()).toContain("Luca Argel e Jhon DouglasSat, Dec 26, 9:30 PM · Casa CapitãoAgenda Cultural de Lisboa€16.50");
  expect(text()).toContain("Viva 2007!Thu, Dec 31 · Praça do ComércioAgenda Cultural de LisboaFree");
  expect(text()).toMatch(/Júlio Pomar: EquusSep 18\s–\sDec 27, 2026 · Panteão Nacionalagendalx\.pt$/);
});

it("keeps the start time of a run of days, and both years when it crosses a year", () => {
  show(cardOf([{ ...EXHIBITION, date: "2026-12-30", end_date: "2027-01-02", time: "20:00" }]));
  expect(text()).toMatch(/Dec 30, 2026\s–\sJan 2, 2027 · starts 8:00 PM · Panteão Nacional/);
});

it("leaves the listing site off every tile when all come from it and none has a price, and makes the tiles shorter", () => {
  const layout = show(cardOf([EXHIBITION, { ...EXHIBITION, name: "Turn Around", url: page("turn-around") }]));
  expect(layout).toMatchObject({ height: 219.5 });
  expect(text()).not.toContain("agendalx.pt");
  expect(show(cardOf([EXHIBITION]))).toMatchObject({ height: 257.5 });
  expect(text()).toContain("agendalx.pt");
});

it("opens the listing a person clicks", () => {
  show(cardOf([CONCERT, STREET_PARTY]));
  act(() => button("Viva 2007!").click());
  expect(opened).toEqual([{ id: "1", name: "Viva 2007!", url: page("viva-2007") }]);
});

it("shows a film's time and cinema under its name, without the listing site", () => {
  show(cardOf([FILM, { ...FILM, name: "Raposa manhosa", note: "Animation, 45 min" }]));
  expect(text()).toBe("Sozinho em casaWed, Dec 30, 10:00 AM · Cinemateca PortuguesaRaposa manhosaAnimation, 45 min");
});

it("says on the listing's page where and when its price was read", () => {
  act(() => root.render(createElement(Detail, { card: cardOf([CONCERT, STREET_PARTY]), itemId: "0" })));
  expect(text()).toContain("Luca Argel e Jhon Douglas");
  expect(text()).toContain("€16.50");
  expect(text()).toContain("Read on Agenda Cultural de Lisboa");
  expect(button("Open page")).toBeDefined();
});

it("asks the bot for tickets from the listing's page, and offers that only where a message can be sent", () => {
  const sent: string[] = [];
  const card = cardOf([CONCERT]);
  act(() => root.render(createElement(Detail, { card, itemId: "0", sendAsPerson: (message) => { sent.push(message); } })));
  act(() => button("Get tickets").click());
  expect(sent).toEqual(["Get tickets for Luca Argel e Jhon Douglas, Sat, Dec 26, 9:30 PM, Casa Capitão from Agenda Cultural de Lisboa"]);
  act(() => root.render(createElement(Detail, { card, itemId: "0" })));
  expect(button("Get tickets")).toBeUndefined();
});
