// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { places } from "../../../../../../../packages/shared/cards/places";
import type { CardItem } from "@/components/organisms/found-cards/view";
import { Card, Detail } from ".";
import { size } from "./size";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FRIDAY_EVENING = Date.UTC(2026, 11, 25, 19, 56);
const GUIDE = { name: "guide.example", url: "https://guide.example/lisbon" };
const CASTLE = { name: "Castelo de São Jorge", address: "Rua de Santa Cruz do Castelo", position: { lat: 38.7139, lon: -9.1335 }, category: "landmark", url: "https://www.castelodesaojorge.pt/", hours: "Mo-Su 09:00-21:00", rating: { value: 4.6, count: 80 }, price_level: 2 };
const MUSEUM = { name: "Museu do Fado", address: "Largo do Chafariz de Dentro 1", position: { lat: 38.711, lon: -9.1277 }, category: "museum", hours: "Tu-Su 10:00-18:00" };
const VIEWPOINT = { name: "Miradouro das Portas do Sol", address: "Largo Portas do Sol", position: { lat: 38.7123, lon: -9.1304 } };
const cafe = (index: number) => ({ name: `Café ${index}`, address: `${index} Quay Street` });

let root: Root;
let opened: CardItem[];

const cardOf = (found: unknown[], more: object = {}) => places.parse({ source: GUIDE, time_zone: "Europe/Lisbon", places: found, ...more }, FRIDAY_EVENING);
const button = (words: string) => [...document.querySelectorAll("button")].find((one) => one.textContent!.includes(words))!;
const text = () => document.body.textContent!;
const named = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

function show(card: ReturnType<typeof cardOf>, room = 712) {
  const layout = size(card, room);
  act(() => root.render(createElement(Card, { card, layout, unfolded: false, unfold: () => {}, openItem: (item) => { opened.push(item); return true; } })));
  return layout;
}

beforeEach(() => {
  vi.useFakeTimers({ now: FRIDAY_EVENING, toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  setLocale("en");
  opened = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

it("draws places with a position on a map of the measured size, narrower where the chat is", () => {
  expect(size(cardOf([CASTLE, MUSEUM]), 712)).toMatchObject({ form: "map", width: 708, height: 440, tileWidth: 288 });
  expect(size(cardOf([CASTLE, MUSEUM]), 320)).toMatchObject({ form: "map", width: 320, height: 440, tileWidth: 274 });
});

it("draws up to three places without a map as rows and more as a strip", () => {
  expect(size(cardOf([1, 2, 3].map(cafe)), 712)).toMatchObject({ form: "rows", width: 560, height: 300 });
  expect(size(cardOf([cafe(1)]), 712)).toMatchObject({ form: "rows", width: 560, height: 108 });
  expect(size(cardOf([1, 2, 3, 4].map(cafe)), 712)).toMatchObject({ form: "strip", width: 712, height: 244, tileWidth: 200 });
  expect(size(cardOf([CASTLE, MUSEUM], { layout: "list" }), 712)).toMatchObject({ form: "rows" });
});

it("makes the strip shorter when the address line is left out because every place shares it", () => {
  expect(size(cardOf([1, 2, 3, 4].map((index) => ({ ...cafe(index), address: "Lisbon" }))), 712)).toMatchObject({ form: "strip", height: 212 });
});

it.each([["on the map", {}], ["in rows", { layout: "list" }]])("opens the place's own page from its tile %s, and its spot on the open map when it has no page", (_form, more) => {
  show(cardOf([CASTLE, VIEWPOINT], more));
  act(() => button("Castelo de São Jorge").click());
  act(() => button("Miradouro das Portas do Sol").click());
  expect(opened).toEqual([
    { id: "0", name: "Castelo de São Jorge", url: "https://www.castelodesaojorge.pt/" },
    { id: "1", name: "Miradouro das Portas do Sol", url: "https://www.openstreetmap.org/?mlat=38.7123&mlon=-9.1304#map=17/38.7123/-9.1304" },
  ]);
});

it("says Open or Closed from the opening times in the place's zone, and nothing for a place without times", () => {
  show(cardOf([CASTLE, MUSEUM, VIEWPOINT]));
  expect(button("Castelo de São Jorge").textContent).toContain("Open · Landmark");
  expect(button("Museu do Fado").textContent).toContain("Closed · Museum");
  expect(button("Miradouro das Portas do Sol").textContent).not.toMatch(/Open|Closed/);
});

it("says neither Open nor Closed when the card does not say which zone the places are in", () => {
  show(cardOf([CASTLE, MUSEUM], { time_zone: undefined }));
  expect(button("Castelo de São Jorge").textContent).not.toMatch(/Open|Closed/);
  expect(button("Museu do Fado").textContent).toBe("Museu do FadoMuseumLargo do Chafariz de Dentro 1");
});

it("adds when that changes in rows: the closing time, or the day and time it opens again", () => {
  show(cardOf([CASTLE, MUSEUM], { layout: "list" }));
  expect(button("Castelo de São Jorge").textContent).toContain("Open · Closes 9 PM · Landmark");
  expect(button("Museu do Fado").textContent).toContain("Closed · Opens Sat 10 AM · Museum");
});

it("turns Open into Closed when the closing time passes while the card is on screen", () => {
  show(cardOf([CASTLE, MUSEUM]));
  act(() => { vi.advanceTimersByTime(65 * 60_000); });
  expect(button("Castelo de São Jorge").textContent).toContain("Closed · Landmark");
});

it("shows price marks and the rating only for a place they were read for", () => {
  show(cardOf([CASTLE, MUSEUM]));
  expect(button("Castelo de São Jorge").querySelector('[aria-label="Price level 2 of 4"]')).not.toBeNull();
  expect(button("Castelo de São Jorge").querySelector('[aria-label="Rated 4.6 out of 5"]')).not.toBeNull();
  expect(button("Museu do Fado").querySelector('[aria-label^="Price level"], [aria-label^="Rated"]')).toBeNull();
});

it("leaves out an address that every place repeats", () => {
  show(cardOf([{ ...CASTLE, address: "Lisbon" }, { ...MUSEUM, address: "Lisbon" }]));
  expect(text()).not.toContain("Lisbon");
  show(cardOf([CASTLE, MUSEUM]));
  expect(text()).toContain("Largo do Chafariz de Dentro 1");
});

it("opens a place's own page from its tile in a strip", () => {
  show(cardOf([1, 2, 3, 4].map((index) => ({ ...cafe(index), url: `https://cafe${index}.example/` }))));
  act(() => button("Café 2").click());
  expect(opened).toEqual([{ id: "1", name: "Café 2", url: "https://cafe2.example/" }]);
});

it("counts the places on the map and names each pin", () => {
  show(cardOf([CASTLE, MUSEUM, VIEWPOINT]));
  expect(text()).toContain("3 places");
  expect(document.querySelector('[aria-label="3 places"] button[aria-label="Museu do Fado"]')).not.toBeNull();
});

it("moves to a place's tile from its pin without opening the place", () => {
  show(cardOf([CASTLE, MUSEUM, VIEWPOINT]));
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="3 places"] > div button[aria-label="Museu do Fado"]')!.click());
  expect(document.activeElement).toBe(button("Closed · Museum"));
  expect(opened).toEqual([]);
});

it("keeps the map credit on the card and the full credit behind its button", () => {
  show(cardOf([CASTLE, MUSEUM]));
  expect(text()).toContain("© OpenStreetMap");
  expect(text()).not.toContain("OpenMapTiles");
  act(() => document.querySelector<HTMLButtonElement>('button[aria-label="Map credits"]')!.click());
  expect(text()).toContain("OpenFreeMap© OpenMapTilesData from OpenStreetMap");
});

it.each([["its button", () => named("Leave full screen").click()], ["Escape", () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); }]])("puts the keyboard back on the full screen button when the map is closed with %s", async (_way, close) => {
  show(cardOf([CASTLE, MUSEUM]));
  act(() => { named("Full screen").focus(); named("Full screen").click(); });
  expect(document.querySelector("[role=dialog]")).not.toBeNull();
  act(close);
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(document.querySelector("[role=dialog]")).toBeNull();
  expect(document.activeElement).toBe(named("Full screen"));
});

it("shows a place's week, address, phone and where its facts were read on its page", () => {
  const card = cardOf([{ ...CASTLE, phone: "+351 218 800 620", note: "Last entry 30 minutes before closing." }, MUSEUM]);
  act(() => root.render(createElement(Detail, { card, itemId: "0" })));
  expect(text()).toContain("Castelo de São Jorge");
  expect(text()).toContain("Open · Closes 9 PM");
  expect(text()).toContain("Monday9 AM – 9 PM");
  expect(text()).toContain("Rua de Santa Cruz do Castelo");
  expect(text()).toContain("+351 218 800 620");
  expect(text()).toContain("Last entry 30 minutes before closing.");
  expect(text()).toContain("Read on guide.example");
  expect(text()).not.toContain("Museu do Fado");
});
