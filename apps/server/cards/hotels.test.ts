import { expect, it } from "vite-plus/test";
import { hotels } from "../../../packages/shared/cards/hotels.ts";
import { cardGivenByBot } from "./maker.ts";

const hotelsMaker = cardGivenByBot(hotels);

const SOURCE = { name: "stay.example", url: "https://stay.example/lisbon", read_at: "2026-12-25T19:40:00Z" };
const source = { name: "stay.example", url: "https://stay.example/lisbon", readAt: Date.UTC(2026, 11, 25, 19, 40) };
const QUAY = { name: "The Quay House", url: "https://stay.example/quay", per_night: { amount: 164, currency: "usd" }, rating: { value: 4.4, count: 310 } };

const refusal = async (fields: unknown) => { const made = await hotelsMaker(fields); return made.ok ? "" : made.error; };

it("makes a card of hotels whose prices and ratings carry the page they were read on, with a text that lists them", async () => {
  const made = await hotelsMaker({ source: SOURCE, place: "Lisbon", check_in: "2027-01-10", check_out: "2027-01-11", adults: 2, hotels: [QUAY, { name: "Lantern Hotel", url: "https://stay.example/lantern", sold_out: true }] });
  expect(made).toMatchObject({ ok: true, text: "The Quay House, $164.00/night: https://stay.example/quay\nLantern Hotel, not available: https://stay.example/lantern" });
  expect(made.ok && made.card).toMatchObject({ kind: "hotels", place: "Lisbon", checkIn: "2027-01-10", checkOut: "2027-01-11", adults: 2, hotels: [
    { id: "0", perNight: { amount: 164, currency: "USD", source }, rating: { value: 4.4, count: 310, source } },
    { id: "1", soldOut: true },
  ] });
});

it("keeps the position a bot gives a hotel, and refuses one that is not on the map", async () => {
  const made = await hotelsMaker({ source: SOURCE, hotels: [{ ...QUAY, position: { lat: 38.7139, lon: -9.1335 } }, QUAY] });
  expect(made.ok && made.card.hotels.map(({ position }) => position)).toEqual([{ lat: 38.7139, lon: -9.1335 }, undefined]);
  expect(await refusal({ source: SOURCE, hotels: [{ ...QUAY, position: { lat: 138, lon: 0 } }] })).toMatch(/^hotels\[0\]\.position\.lat: must be a number/);
});

it("refuses a price nobody can trace, a stay that ends before it starts, a score above five and a short row of two hotels", async () => {
  expect(await refusal({ hotels: [QUAY] })).toMatch(/^hotels\[0\]\.per_night: needs the source it was read on\./);
  expect(await refusal({ source: SOURCE, hotels: [QUAY], check_in: "2027-01-11", check_out: "2027-01-10" })).toMatch(/^check_out: must be after/);
  expect(await refusal({ source: SOURCE, hotels: [QUAY], check_in: "Jan 10" })).toMatch(/^check_in: must be written like "2027-01-10"\./);
  expect(await refusal({ source: SOURCE, hotels: [{ ...QUAY, rating: { value: 8.8 } }] })).toMatch(/^hotels\[0\]\.rating\.value: must be a number from 0 to 5\./);
  expect(await refusal({ source: SOURCE, hotels: [QUAY, QUAY], compact: true })).toMatch(/^compact: must be true, with exactly one hotel\./);
  expect(await refusal({})).toMatch(/^hotels: .*hotels takes fields \{hotels/);
});
