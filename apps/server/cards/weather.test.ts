import { describe, expect, it } from "vite-plus/test";
import recorded from "../fixtures/weather-lisbon.json" with { type: "json" };
import { CardRefusal } from "../../../packages/shared/cards/card.ts";
import { weather } from "../../../packages/shared/cards/weather.ts";
import { findPlace } from "../open-data/find-place.ts";
import type { FillHelp } from "./maker.ts";
import { fillWeather } from "./weather.ts";

const NOW = Date.UTC(2026, 11, 26, 0, 20);
const FIELDS = { place: "Lisbon, Portugal", time_zone: "Europe/Lisbon" };
const NO_FORECAST = new CardRefusal("The weather service gave no forecast for this place just now. Say so in text and make up no numbers.");
const notFound = (place: string, zone: string) => new CardRefusal(`place: "${place}" was not found where the clock runs on ${zone}. Name the town with its country and give that town's own time_zone, or answer in text.`);

function web(answers: { place?: unknown; forecast?: unknown; sun?: Record<string, unknown> } = recorded) {
  const asked: { address: string; client: string | undefined }[] = [];
  const help: FillHelp = {
    signal: new AbortController().signal,
    async get(url, { headers }) {
      asked.push({ address: decodeURIComponent(url.href), client: headers["user-agent"] });
      const answer = url.hostname === "photon.komoot.io" ? answers.place
        : url.pathname.includes("/sunrise/") ? answers.sun?.[url.searchParams.get("date")!]
          : url.hostname === "api.met.no" ? answers.forecast : undefined;
      return answer === undefined ? { ok: false, reason: "network" } : { ok: true, url, type: "application/json", body: Buffer.from(JSON.stringify(answer)) };
    },
  };
  return { asked, help };
}

const fill = (fields: unknown, help: FillHelp) => fillWeather(weather.parse(fields, NOW), help);

describe("a weather card", () => {
  it("is filled from the place search and the weather office, for the place and zone the bot named", async () => {
    const card = await fill(FIELDS, web().help);
    expect(card).toMatchObject({
      kind: "weather", place: "Lisbon, Portugal", timeZone: "Europe/Lisbon", daysShown: 3, sentAt: NOW,
      now: { sky: "clear", night: true, temperature: 10.6, feelsLike: 9.9, wind: 7.6, humidity: 89.5 },
      sun: [{ at: Date.UTC(2026, 11, 26, 7, 53), rise: true }, { at: Date.UTC(2026, 11, 26, 17, 21), rise: false }],
    });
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
    const text = weather.text(await fill(FIELDS, web().help));
    expect(text.split("\n").slice(0, 3)).toEqual(["Lisbon, Portugal: 11°C, clear.", "- Today: mostly clear, 8°C to 17°C", "- Sun: partly cloudy, 13°C to 16°C"]);
    expect(text).toMatch(/- Sun: light rain, 15°C to 17°C, 1 mm\nData from MET Norway\.$/);
  });

  it("asks the place search once, only where the zone's clock fits, and the weather office for that position, under a client name that names nobody", async () => {
    const { asked, help } = web();
    await fill(FIELDS, help);
    expect(asked.map(({ address }) => address)).toEqual([
      "https://photon.komoot.io/api/?q=Lisbon,+Portugal&limit=5&bbox=-52.5,-90,52.5,90&lang=en",
      "https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=38.7078&lon=-9.1366",
      "https://api.met.no/weatherapi/sunrise/3.0/sun?lat=38.7078&lon=-9.1366&date=2026-12-26&offset=+00:00",
      "https://api.met.no/weatherapi/sunrise/3.0/sun?lat=38.7078&lon=-9.1366&date=2026-12-27&offset=+00:00",
    ]);
    expect(new Set(asked.map(({ client }) => client))).toEqual(new Set(["chat-cards/1.0"]));
  });

  it("gives the places card the area's position from a search that asks for no language", async () => {
    const { asked, help } = web();
    expect(await findPlace(help, "Lisbon, Portugal")).toMatchObject({ position: { lat: 38.7077507, lon: -9.1365919 } });
    expect(asked.map(({ address }) => address)).toEqual(["https://photon.komoot.io/api/?q=Lisbon,+Portugal&limit=1"]);
  });

  it("takes a town named without its country to be the one where the zone's clock fits", async () => {
    const { asked, help } = web({ ...recorded, place: recorded.placeByTownAlone });
    expect(await fill({ place: "Lisbon", time_zone: "Europe/Lisbon" }, help)).toMatchObject({ place: "Lisbon, Portugal", askedFor: "Lisbon", now: { temperature: 10.6 } });
    expect(asked.slice(0, 2).map(({ address }) => address)).toEqual([
      "https://photon.komoot.io/api/?q=Lisbon&limit=5&bbox=-52.5,-90,52.5,90&lang=en",
      "https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=38.7078&lon=-9.1366",
    ]);
  });

  it("leaves the bot's words out where the place search found the same name", async () => {
    const card = await fill({ place: "lisbon, portugal", time_zone: "Europe/Lisbon" }, web().help);
    expect(card.place).toBe("Lisbon, Portugal");
    expect(card).not.toHaveProperty("askedFor");
  });

  it("refuses a name whose every match lies where the zone's clock does not fit, and asks the weather office nothing", async () => {
    const { asked, help } = web({ ...recorded, place: recorded.placeByTownAloneAnywhere });
    await expect(fill({ place: "Lisbon", time_zone: "Pacific/Auckland" }, help)).rejects.toThrow(notFound("Lisbon", "Pacific/Auckland"));
    expect(asked.map(({ address }) => address)).toEqual(["https://photon.komoot.io/api/?q=Lisbon&limit=5&lang=en"]);
  });

  it("counts the days in the place's own zone", async () => {
    const { asked, help } = web();
    const card = await fill({ place: "Lisbon, Portugal", time_zone: "America/Sao_Paulo", days: 5, rain: true }, help);
    expect(card).toMatchObject({ timeZone: "America/Sao_Paulo", daysShown: 5, rain: true });
    expect(card.days[0]!.date).toBe("2026-12-25");
    expect(asked[2]!.address).toContain("date=2026-12-25&offset=-03:00");
  });

  it("shows the forecast without sunrise and sunset when only those are missing", async () => {
    expect(await fill(FIELDS, web({ ...recorded, sun: {} }).help)).toMatchObject({ sun: [], now: { temperature: 10.6 } });
  });

  it("refuses a place the search does not know, and asks the weather office nothing", async () => {
    const { asked, help } = web({ ...recorded, place: { type: "FeatureCollection", features: [] } });
    await expect(fill({ place: "Lisbonn, Portugul", time_zone: "Europe/Lisbon" }, help)).rejects.toThrow(notFound("Lisbonn, Portugul", "Europe/Lisbon"));
    expect(asked).toHaveLength(1);
  });

  it("refuses when the place search or the weather office does not answer, and invents no forecast", async () => {
    await expect(fill(FIELDS, web({}).help)).rejects.toThrow(notFound("Lisbon, Portugal", "Europe/Lisbon"));
    for (const forecast of [undefined, { properties: { timeseries: [] } }, "busy"]) {
      await expect(fill(FIELDS, web({ ...recorded, forecast }).help)).rejects.toThrow(NO_FORECAST);
    }
  });

  it("names a missing or wrong field", () => {
    const refused = (fields: unknown) => () => weather.parse(fields, NOW);
    expect(refused({ place: "Lisbon, Portugal" })).toThrow(/^time_zone: is required\./);
    expect(refused({ place: "Lisbon, Portugal", time_zone: "Lisbon" })).toThrow(/^time_zone: must be an IANA zone/);
    expect(refused({ time_zone: "Europe/Lisbon" })).toThrow(/^place: is required\./);
    expect(refused({ ...FIELDS, days: 11 })).toThrow(/^days: must be a whole number from 1 to 10\./);
    expect(refused({ ...FIELDS, rain: "yes" })).toThrow(/^rain: must be true or false\./);
    expect(refused({ ...FIELDS, temperature: 11 })).toThrow(/^fields: has no field "temperature"\./);
  });
});
