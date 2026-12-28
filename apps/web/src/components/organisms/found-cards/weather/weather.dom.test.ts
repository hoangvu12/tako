// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { weather } from "../../../../../../../scripts/testing/chat-gallery/cards/weather";
import { Card } from ".";
import { size } from "./size";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const [LISBON, THREE_DAYS_IN_ALL, WEEK, RAINY_TOKYO] = weather as [typeof weather[0], typeof weather[0], typeof weather[0], typeof weather[0]];

let root: Root;
let unfolded: number;

const text = () => document.body.textContent!;
const button = (words: string) => [...document.querySelectorAll("button")].find((one) => one.textContent!.includes(words))!;
const named = (label: string) => document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

function show(card = LISBON, room = 712) {
  act(() => root.render(createElement(Card, { card, layout: size(card, room), unfolded: false, unfold: () => { unfolded += 1; }, openItem: () => false })));
}

beforeEach(() => {
  vi.useFakeTimers({ now: LISBON.sentAt, toFake: ["Date"] });
  setLocale("en");
  localStorage.setItem("tako.weatherUnit", "c");
  unfolded = 0;
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  localStorage.clear();
  vi.useRealTimers();
});

it("takes the measured size for its days and its rain graph, and the whole width of a narrow chat", () => {
  expect(size(LISBON, 712)).toMatchObject({ width: 560, height: 454 });
  expect(size(THREE_DAYS_IN_ALL, 712)).toMatchObject({ width: 560, height: 420 });
  expect(size(WEEK, 712)).toMatchObject({ width: 560, height: 622 });
  expect(size(RAINY_TOKYO, 712)).toMatchObject({ width: 560, height: 640 });
  expect(size(LISBON, 358)).toMatchObject({ width: 358, height: 454 });
  expect(size(LISBON, 288)).toMatchObject({ width: 288, height: 454 });
});

it("shows now, the coming hours with sunrise at the place's own time, three days and the credit", () => {
  show();
  expect(text()).toContain("Lisbon, Portugal");
  expect(text()).toContain("11°ClearFeels like 10° · H:17° L:8°Wind 8 km/h · Humidity 90%");
  expect(text()).toContain("Now");
  expect(text()).toContain("7:53 AM");
  expect(text()).toContain("Sunrise");
  expect(text()).toMatch(/Today8°17°Sun13°16°Mon11°16°Show more/);
  expect(text()).toContain("Data from MET Norway");
  expect(text()).toContain("Updated");
});

it("switches every number to Fahrenheit and miles, and starts the next card that way", () => {
  show();
  act(() => named("Fahrenheit").click());
  expect(text()).toContain("51°ClearFeels like 50° · H:62° L:46°Wind 5 mph");
  expect(named("Fahrenheit").closest("[role=radio]")!.getAttribute("aria-checked")).toBe("true");
  act(() => root.unmount());
  root = createRoot(document.body.appendChild(document.createElement("div")));
  show(RAINY_TOKYO);
  expect(text()).toContain("42°Cloudy");
});

it("shows a picked day in place of now, and now again when it is pressed a second time", () => {
  show();
  act(() => button("Sun").click());
  expect(text()).toContain("16°Partly cloudySunday · H:16° L:13°Precipitation 0 mm");
  expect(text()).not.toContain("Hourly forecast");
  expect(text()).not.toContain("Sunrise");
  act(() => button("Sun").click());
  expect(text()).toContain("11°ClearFeels like 10°");
  expect(text()).toContain("Hourly forecast");
});

it("shows every day after Show more, asking for the room, and three again after Show less", () => {
  show();
  expect(text()).not.toContain("Tue");
  act(() => button("Show more").click());
  expect(unfolded).toBe(1);
  expect(text()).toMatch(/Tue10°14°.*Sat10°15°Sun1 mm15°17°Show less/);
  act(() => button("Show less").click());
  expect(text()).not.toContain("Tue");
});

it("offers no Show more when every day already shows", () => {
  show(THREE_DAYS_IN_ALL);
  expect(text()).toMatch(/Mon11°16°Data from MET Norway/);
});

it("adds the rain by the hour and the amount under each day when the bot asked for rain", () => {
  show(RAINY_TOKYO);
  expect(text()).toContain("6°CloudyFeels like 2° · H:6° L:1°Precipitation 2 mm");
  expect(document.querySelector('[role="img"]')!.getAttribute("aria-label")).toBe("Precipitation 2 mm");
  expect(text()).toMatch(/Today2 mm1°6°Sun0 mm-1°5°/);
});
