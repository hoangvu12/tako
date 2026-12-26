import { expect, it } from "vite-plus/test";
import { cars } from "../../../packages/shared/cards/cars.ts";
import { cardGivenByBot } from "./maker.ts";

const carsMaker = cardGivenByBot(cars);

const SOURCE = { name: "rent.example", url: "https://rent.example/lisbon", read_at: "2026-12-25T19:40:00Z" };
const source = { name: "rent.example", url: "https://rent.example/lisbon", readAt: Date.UTC(2026, 11, 25, 19, 40) };
const CLIO = { name: "Renault Clio or similar", url: "https://rent.example/clio", company: "Rent", seats: 5, per_day: { amount: 38, currency: "usd" } };

const refusal = async (fields: unknown) => { const made = await carsMaker(fields); return made.ok ? "" : made.error; };

it("makes a card of cars whose prices carry the page they were read on, with a text that lists them", async () => {
  const made = await carsMaker({ source: SOURCE, place: "Lisbon Airport", pick_up: "2027-01-10T10:00", drop_off: "2027-01-13T10:00", cars: [CLIO, { name: "Kia Picanto", url: "https://rent.example/picanto", total: { amount: 16.55, currency: "USD" } }] });
  expect(made).toMatchObject({ ok: true, text: "Renault Clio or similar, $38.00/day at Rent: https://rent.example/clio\nKia Picanto, $16.55 total: https://rent.example/picanto" });
  expect(made.ok && made.card).toMatchObject({ kind: "cars", place: "Lisbon Airport", pickUp: "2027-01-10T10:00", dropOff: "2027-01-13T10:00", cars: [
    { id: "0", name: "Renault Clio or similar", seats: 5, perDay: { amount: 38, currency: "USD", source } },
    { id: "1", total: { amount: 16.55, currency: "USD", source } },
  ] });
});

it("makes a card of rental counters", async () => {
  const made = await carsMaker({ counters: [{ name: "Rent, Arrivals", address: "Terminal 1", url: "https://rent.example/desk", hours: ["Mon to Sun: 7 AM to midnight"], rating: { value: 4.1 }, source: SOURCE }] });
  expect(made).toMatchObject({ ok: true, text: "Rent, Arrivals, Terminal 1: https://rent.example/desk", card: { counters: [{ id: "0", hours: ["Mon to Sun: 7 AM to midnight"], rating: { value: 4.1, source } }] } });
});

it("refuses a price nobody can trace, both lists at once, a return before the pick-up and a short row of two cars", async () => {
  expect(await refusal({ cars: [CLIO] })).toMatch(/^cars\[0\]\.per_day: needs the source it was read on\./);
  expect(await refusal({ cars: [{ ...CLIO, per_day: undefined }], counters: [{ name: "Rent" }] })).toMatch(/^fields: give cars or counters, one of the two\./);
  expect(await refusal({})).toMatch(/^fields: give cars or counters, one of the two\. cars takes fields \{cars or counters/);
  expect(await refusal({ source: SOURCE, cars: [CLIO], pick_up: "2027-01-13T10:00", drop_off: "2027-01-10T10:00" })).toMatch(/^drop_off: must be after/);
  expect(await refusal({ source: SOURCE, cars: [CLIO], pick_up: "10 January" })).toMatch(/^pick_up: must be written like "2027-01-10T10:00"\./);
  expect(await refusal({ source: SOURCE, cars: [CLIO, CLIO], compact: true })).toMatch(/^compact: must be true, with exactly one car\./);
  expect(await refusal({ source: SOURCE, cars: [{ ...CLIO, gearbox: "stick" }] })).toMatch(/^cars\[0\]\.gearbox: must be one of automatic, manual\./);
});
