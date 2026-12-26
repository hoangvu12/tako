import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import recorded from "../fixtures/weather-lisbon.json" with { type: "json" };
import type { WeatherCard } from "../../../packages/shared/cards/weather.ts";
import { makeCard } from "./index.ts";
import type { Reach } from "./maker.ts";

const NOW = Date.UTC(2026, 11, 26, 0, 20);
const ASKED = { kind: "weather", fields: { place: "Lisbon, Portugal", time_zone: "Europe/Lisbon" } };

function web(answers: { place?: unknown; forecast?: unknown; sun?: Record<string, unknown> } = recorded) {
  const asked: { address: string; client: string | undefined }[] = [];
  const reach: Reach = async (url, { headers }) => {
    asked.push({ address: decodeURIComponent(url.href), client: headers["user-agent"] });
    const answer = url.hostname === "photon.komoot.io" ? answers.place
      : url.pathname.includes("/sunrise/") ? answers.sun?.[url.searchParams.get("date")!]
        : url.hostname === "api.met.no" ? answers.forecast : undefined;
    return answer === undefined ? { ok: false, reason: "network" } : { ok: true, url, type: "application/json", body: Buffer.from(JSON.stringify(answer)) };
  };
  return { asked, reach };
}

beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

describe("a weather card", () => {
  it("is filled from the place search and the weather office, for the place and zone the bot named", async () => {
    const { reach } = web();
    const made = await makeCard(ASKED, reach);
    expect(made).toMatchObject({ ok: true, card: {
      kind: "weather", place: "Lisbon, Portugal", timeZone: "Europe/Lisbon", daysShown: 3, sentAt: NOW,
      now: { sky: "clear", night: true, temperature: 10.6, feelsLike: 9.9, wind: 7.6, humidity: 89.5 },
      sun: [{ at: Date.UTC(2026, 11, 26, 7, 53), rise: true }, { at: Date.UTC(2026, 11, 26, 17, 21), rise: false }],
    } });
    const { card } = made as { card: WeatherCard };
    expect(card.days.slice(0, 3)).toEqual([
      { date: "2026-12-26", sky: "fair", low: 7.5, high: 16.7, rain: 0 },
      { date: "2026-12-27", sky: "partlyCloudy", low: 12.6, high: 16.2, rain: 0 },
      { date: "2026-12-28", sky: "partlyCloudy", low: 10.5, high: 15.6, rain: 0 },
    ]);
    expect(card.days.at(-1)).toEqual({ date: "2027-01-03", sky: "lightRain", low: 15.1, high: 16.8, rain: 1.4 });
    expect(card.steps[0]).toEqual({ at: Date.UTC(2026, 11, 26, 0), hours: 1, sky: "clear", night: true, temperature: 10.6, rain: 0 });
    expect(card.steps.at(-1)).toMatchObject({ at: Date.UTC(2027, 0, 4, 6), hours: 6, rain: 0.1 });
  });

  it("gives the chat a text with today and the coming days, and the credit", async () => {
    const made = await makeCard(ASKED, web().reach);
    expect((made as { text: string }).text.split("\n").slice(0, 3)).toEqual(["Lisbon, Portugal: 11°C, clear.", "- Today: mostly clear, 8°C to 17°C", "- Sun: partly cloudy, 13°C to 16°C"]);
    expect((made as { text: string }).text).toMatch(/- Sun: light rain, 15°C to 17°C, 1 mm\nData from MET Norway\.$/);
  });

  it("asks the place search once and the weather office for that position, under a client name that names nobody", async () => {
    const { asked, reach } = web();
    await makeCard(ASKED, reach);
    expect(asked.map(({ address }) => address)).toEqual([
      "https://photon.komoot.io/api/?q=Lisbon,+Portugal&limit=1",
      "https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=38.7078&lon=-9.1366",
      "https://api.met.no/weatherapi/sunrise/3.0/sun?lat=38.7078&lon=-9.1366&date=2026-12-26&offset=+00:00",
      "https://api.met.no/weatherapi/sunrise/3.0/sun?lat=38.7078&lon=-9.1366&date=2026-12-27&offset=+00:00",
    ]);
    expect(new Set(asked.map(({ client }) => client))).toEqual(new Set(["chat-cards/1.0"]));
  });

  it("counts the days in the place's own zone", async () => {
    const { asked, reach } = web();
    const made = await makeCard({ kind: "weather", fields: { place: "Lisbon, Portugal", time_zone: "Asia/Tokyo", days: 5, rain: true } }, reach);
    expect(made).toMatchObject({ ok: true, card: { timeZone: "Asia/Tokyo", daysShown: 5, rain: true, days: expect.arrayContaining([expect.objectContaining({ date: "2027-01-04" })]) } });
    expect(asked[2]!.address).toContain("date=2026-12-26&offset=+09:00");
  });

  it("shows the forecast without sunrise and sunset when only those are missing", async () => {
    expect(await makeCard(ASKED, web({ ...recorded, sun: {} }).reach)).toMatchObject({ ok: true, card: { sun: [], now: { temperature: 10.6 } } });
  });

  it("refuses a place the search does not know, and asks the weather office nothing", async () => {
    const { asked, reach } = web({ ...recorded, place: { type: "FeatureCollection", features: [] } });
    expect(await makeCard({ kind: "weather", fields: { place: "Lisbonn, Portugul", time_zone: "Europe/Lisbon" } }, reach))
      .toEqual({ ok: false, error: expect.stringMatching(/^place: "Lisbonn, Portugul" was not found\. Name the town with its region or country, or answer in text\. weather takes fields \{place, time_zone/) });
    expect(asked).toHaveLength(1);
  });

  it("refuses when the place search or the weather office does not answer, and invents no forecast", async () => {
    expect(await makeCard(ASKED, web({}).reach)).toMatchObject({ ok: false, error: expect.stringMatching(/^place: "Lisbon, Portugal" was not found\./) });
    for (const forecast of [undefined, { properties: { timeseries: [] } }, "busy"]) {
      expect(await makeCard(ASKED, web({ ...recorded, forecast }).reach)).toEqual({ ok: false, error: expect.stringMatching(/^The weather service gave no forecast for this place just now\. Say so in text and make up no numbers\./) });
    }
  });

  it("names a missing or wrong field before asking anyone", async () => {
    const { asked, reach } = web();
    const refused = async (fields: unknown) => (await makeCard({ kind: "weather", fields }, reach) as { error: string }).error;
    expect(await refused({ place: "Lisbon, Portugal" })).toMatch(/^time_zone: is required\./);
    expect(await refused({ place: "Lisbon, Portugal", time_zone: "Lisbon" })).toMatch(/^time_zone: must be an IANA zone/);
    expect(await refused({ time_zone: "Europe/Lisbon" })).toMatch(/^place: is required\./);
    expect(await refused({ ...ASKED.fields, days: 11 })).toMatch(/^days: must be a whole number from 1 to 10\./);
    expect(await refused({ ...ASKED.fields, rain: "yes" })).toMatch(/^rain: must be true or false\./);
    expect(await refused({ ...ASKED.fields, temperature: 11 })).toMatch(/^fields: has no field "temperature"\./);
    expect(asked).toEqual([]);
  });
});
