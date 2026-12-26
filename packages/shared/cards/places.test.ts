import { describe, expect, it } from "vite-plus/test";
import { places } from "./places.ts";
import { openStateAt, readOpeningHours } from "./places-hours.ts";

const NOW = Date.UTC(2026, 11, 25, 19, 56);
const GUIDE = { name: "guide.example", url: "https://guide.example/lisbon" };
const refusal = (fields: unknown): string => {
  try {
    places.parse(fields, NOW);
  } catch (error) {
    return (error as Error).message;
  }
  return "accepted";
};

describe("a places card from a bot", () => {
  it("keeps what the bot read, each rating, price level and opening time with its source", () => {
    const card = places.parse({ time_zone: "Europe/Lisbon", source: GUIDE, places: [{ name: "Clube de Fado", address: "Rua de São João da Praça 86", category: "food", label: "Fado house", rating: { value: 4.4, count: 12 }, price_level: 3, hours: "Mo-Su 20:00-02:00" }] }, NOW);
    const source = { ...GUIDE, readAt: NOW };
    expect(card).toMatchObject({ kind: "places", timeZone: "Europe/Lisbon", places: [{ id: "0", name: "Clube de Fado", label: "Fado house", rating: { value: 4.4, count: 12, source }, priceLevel: { level: 3, source }, hours: { source } }] });
    expect(card.list).toBeUndefined();
  });

  it("refuses a place with neither an address nor a position, and a fact without its source", () => {
    expect(refusal({ places: [{ name: "Somewhere" }] })).toBe("places[0]: needs an address or a position.");
    expect(refusal({ places: [{ name: "A", address: "B", rating: { value: 4 } }] })).toMatch(/^places\[0\]\.rating: needs the source/);
    expect(refusal({ places: [{ name: "A", address: "B", price_level: 2 }] })).toMatch(/^places\[0\]\.price_level: needs the source/);
    expect(refusal({ places: [{ name: "A", position: { lat: 91, lon: 0 } }] })).toMatch(/^places\[0\]\.position\.lat: must be a number/);
    expect(refusal({ places: [{ name: "A", address: "B", category: "castle" }] })).toMatch(/^places\[0\]\.category: must be one of food, cafe/);
  });

  it("refuses opening times it cannot read and a zone that does not exist, saying how to write them", () => {
    expect(refusal({ source: GUIDE, places: [{ name: "A", address: "B", hours: "by appointment" }] })).toMatch(/^places\[0\]\.hours: write them like "Mo-Fr 09:00-18:00/);
    expect(refusal({ time_zone: "Lisbon", places: [{ name: "A", address: "B" }] })).toBe('time_zone: must be an IANA zone like "Europe/Lisbon".');
  });

  it("shows rows instead of the map when asked for a list", () => {
    expect(places.parse({ layout: "list", places: [{ name: "A", address: "B" }] }, NOW).list).toBe(true);
    expect(refusal({ layout: "grid", places: [{ name: "A", address: "B" }] })).toBe('layout: must be "map" or "list".');
  });

  it("says the same in plain text, one line a place", () => {
    const card = places.parse({ places: [{ name: "Museu do Fado", address: "Largo do Chafariz de Dentro 1", url: "https://www.museudofado.pt/" }, { name: "Sé de Lisboa", position: { lat: 38.7098, lon: -9.1326 }, label: "Cathedral" }] }, NOW);
    expect(places.text(card)).toBe("- Museu do Fado, Largo do Chafariz de Dentro 1: https://www.museudofado.pt/\n- Sé de Lisboa, Cathedral");
  });
});

describe("opening times", () => {
  const stateOf = (words: string, at = NOW, zone = "Europe/Lisbon") => openStateAt(readOpeningHours(words)!, zone, at);

  it("says open until the closing time, in the place's own zone", () => {
    expect(stateOf("Mo-Su 09:00-21:00")).toEqual({ open: true, nextChange: { inDays: 0, minuteOfDay: 21 * 60 } });
    expect(stateOf("Mo-Su 09:00-21:00", NOW, "Asia/Tokyo")).toEqual({ open: false, nextChange: { inDays: 0, minuteOfDay: 9 * 60 } });
  });

  it("is shut on a day of the year the place names, until it opens again", () => {
    expect(stateOf("Tu-Su 10:00-18:00; Jan 1,May 1,Dec 25 off", Date.UTC(2026, 11, 25, 12))).toEqual({ open: false, nextChange: { inDays: 1, minuteOfDay: 600 } });
  });

  it("stays open past midnight from the evening before", () => {
    expect(stateOf("Mo-Sa 20:00-02:00", Date.UTC(2026, 11, 26, 1))).toEqual({ open: true, nextChange: { inDays: 0, minuteOfDay: 120 } });
    expect(stateOf("Mo-Sa 20:00-02:00", Date.UTC(2026, 11, 28, 1))).toEqual({ open: false, nextChange: { inDays: 0, minuteOfDay: 1_200 } });
  });

  it("names the later day a shut place opens again, and no time for a place that never shuts", () => {
    expect(stateOf("Mo-Fr 09:00-17:00")).toEqual({ open: false, nextChange: { inDays: 3, minuteOfDay: 540 } });
    expect(stateOf("24/7")).toEqual({ open: true });
  });

  it("stays open through midnight where the next day starts open, until a day the place names as shut", () => {
    expect(stateOf("24/7; Dec 25 off", Date.UTC(2026, 11, 23, 12))).toEqual({ open: true, nextChange: { inDays: 2, minuteOfDay: 0 } });
    expect(stateOf("24/7; Dec 25 off", Date.UTC(2026, 11, 25, 12))).toEqual({ open: false, nextChange: { inDays: 1, minuteOfDay: 0 } });
    expect(stateOf("24/7; Dec 25 off", Date.UTC(2026, 5, 1, 12))).toEqual({ open: true });
    expect(stateOf("Mo-Fr 00:00-24:00; Sa 00:00-14:00", Date.UTC(2026, 11, 24, 12))).toEqual({ open: true, nextChange: { inDays: 2, minuteOfDay: 840 } });
  });

  it("gives nothing for wording it cannot read, and skips rules for public holidays", () => {
    expect(readOpeningHours("Apr-Sep 10:00-19:00")).toBeUndefined();
    expect(readOpeningHours("sunrise-sunset")).toBeUndefined();
    expect(readOpeningHours("Mo-Su off")).toBeUndefined();
    expect(readOpeningHours("10:00-18:00; PH off")).toEqual(readOpeningHours("10:00-18:00"));
  });
});
