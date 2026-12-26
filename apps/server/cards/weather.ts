import { CardRefusal } from "../../../packages/shared/cards/card.ts";
import type { Position } from "../../../packages/shared/cards/places.ts";
import { isoDateIn, MOST_DAYS, weather, type Sky, type WeatherAsked, type WeatherCard, type WeatherDay, type WeatherStep } from "../../../packages/shared/cards/weather.ts";
import { isRecord } from "../../../packages/shared/json.ts";
import { findPlace } from "../open-data/find-place.ts";
import { getJson } from "../open-data/get.ts";
import { cardFilledByApp, type FillHelp } from "./maker.ts";

const FORECAST = "https://api.met.no/weatherapi/locationforecast/2.0/complete";
const SUN = "https://api.met.no/weatherapi/sunrise/3.0/sun";
const FORECAST_WITHIN_MS = 5_000;
const SUN_WITHIN_MS = 3_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const A_WHOLE_DAY_HOURS = 18;
const MORNING_HOUR = 7;

const SKY_BY_SYMBOL: [RegExp, Sky][] = [
  [/thunder/u, "thunder"], [/sleet/u, "sleet"], [/snow/u, "snow"], [/^heavyrain/u, "heavyRain"], [/^lightrain/u, "lightRain"], [/^rain/u, "rain"],
  [/^fog/u, "fog"], [/^cloudy/u, "cloudy"], [/^partlycloudy/u, "partlyCloudy"], [/^fair/u, "fair"], [/^clearsky/u, "clear"],
];

const skyOf = (symbol: unknown): Sky | undefined => typeof symbol === "string" ? SKY_BY_SYMBOL.find(([pattern]) => pattern.test(symbol))?.[1] : undefined;

interface Stretch { symbol?: unknown; rain: number; low?: number; high?: number }
interface Reading extends WeatherStep { halfDaySky?: Sky; low: number; high: number }

const tenths = (value: number): number => Math.round(value * 10) / 10;
const numberOr = <Otherwise>(value: unknown, otherwise: Otherwise): number | Otherwise => typeof value === "number" && Number.isFinite(value) ? value : otherwise;

function stretchOf(value: unknown): Stretch | undefined {
  if (!isRecord(value)) return undefined;
  const details = isRecord(value.details) ? value.details : {};
  return {
    symbol: isRecord(value.summary) ? value.summary.symbol_code : undefined,
    rain: numberOr(details.precipitation_amount, 0),
    low: numberOr(details.air_temperature_min, undefined),
    high: numberOr(details.air_temperature_max, undefined),
  };
}

/** api.met.no gives the wind in metres a second, an hour for each of the first two days or so and six hours after that
 * (locationforecast 2.0). */
function readForecast(answer: unknown, now: number): { now: WeatherCard["now"]; readings: Reading[] } | undefined {
  const series = isRecord(answer) && isRecord(answer.properties) && Array.isArray(answer.properties.timeseries) ? answer.properties.timeseries as unknown[] : [];
  let current: WeatherCard["now"] | undefined;
  const readings: Reading[] = [];
  for (const [index, entry] of series.entries()) {
    const next = series[index + 1];
    if (!isRecord(entry) || !isRecord(entry.data) || !isRecord(entry.data.instant) || !isRecord(entry.data.instant.details)) continue;
    const at = Date.parse(String(entry.time));
    const hours = isRecord(next) && Date.parse(String(next.time)) - at === HOUR_MS ? 1 : 6;
    const stretch = stretchOf(hours === 1 ? entry.data.next_1_hours : entry.data.next_6_hours);
    const { air_temperature: temperature, apparent_air_temperature: feelsLike, wind_speed: wind, relative_humidity: humidity } = entry.data.instant.details;
    const sky = skyOf(stretch?.symbol);
    if (!stretch || !sky || typeof temperature !== "number" || at + hours * HOUR_MS <= now) continue;
    const night = String(stretch.symbol).endsWith("_night") ? { night: true as const } : {};
    if (!current && typeof wind === "number" && typeof humidity === "number") {
      current = { sky, ...night, temperature, ...(typeof feelsLike === "number" ? { feelsLike } : {}), wind: tenths(wind * 3.6), humidity };
    }
    const halfDaySky = skyOf(stretchOf(entry.data.next_12_hours)?.symbol);
    readings.push({ at, hours, sky, ...night, temperature, rain: stretch.rain, low: Math.min(temperature, stretch.low ?? temperature), high: Math.max(temperature, stretch.high ?? temperature), ...(halfDaySky ? { halfDaySky } : {}) });
  }
  return current && { now: current, readings };
}

const hourIn = (timeZone: string, at: number): number => Number(new Intl.DateTimeFormat("en", { timeZone, hour: "numeric", hourCycle: "h23" }).format(at));

function daysOf(readings: Reading[], timeZone: string): WeatherDay[] {
  const byDate = new Map<string, Reading[]>();
  for (const reading of readings) {
    const date = isoDateIn(timeZone, reading.at);
    byDate.set(date, [...byDate.get(date) ?? [], reading]);
  }
  const days = [...byDate].flatMap(([date, ofDay], index): WeatherDay[] => {
    if (index > 0 && ofDay.reduce((sum, { hours }) => sum + hours, 0) < A_WHOLE_DAY_HOURS) return [];
    const fromMorning = (one: Reading) => Math.abs(hourIn(timeZone, one.at) - MORNING_HOUR);
    const summed = ofDay.filter(({ halfDaySky }) => halfDaySky).toSorted((a, b) => fromMorning(a) - fromMorning(b))[0];
    return [{
      date,
      sky: summed?.halfDaySky ?? ofDay[0]!.sky,
      low: Math.min(...ofDay.map(({ low }) => low)),
      high: Math.max(...ofDay.map(({ high }) => high)),
      rain: tenths(ofDay.reduce((sum, { rain }) => sum + rain, 0)),
    }];
  });
  return days.slice(0, MOST_DAYS);
}

function offsetIn(timeZone: string, at: number): string {
  const name = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" }).formatToParts(at).find(({ type }) => type === "timeZoneName")!.value;
  return name.slice(3) || "+00:00";
}

async function sunOn(help: FillHelp, position: string[][], timeZone: string, at: number): Promise<WeatherCard["sun"]> {
  const url = new URL(SUN);
  for (const [name, value] of [...position, ["date", isoDateIn(timeZone, at)], ["offset", offsetIn(timeZone, at)]]) url.searchParams.set(name!, value!);
  const answer = await getJson(help, url, SUN_WITHIN_MS);
  const read = isRecord(answer) && isRecord(answer.properties) ? answer.properties : {};
  return [["sunrise", true] as const, ["sunset", false] as const].flatMap(([name, rise]) => {
    const moment = read[name];
    const time = isRecord(moment) && typeof moment.time === "string" ? Date.parse(moment.time) : NaN;
    return Number.isNaN(time) ? [] : [{ at: time, rise }];
  });
}

function hoursFromUtc(offset: string): number {
  const [hours, minutes] = offset.slice(1).split(":").map(Number);
  return (offset.startsWith("-") ? -1 : 1) * (hours! + minutes! / 60);
}

/** api.met.no refuses coordinates with more than four decimals (terms of service, 2026). */
const metPosition = ({ lat, lon }: Position): string[][] => [["lat", lat.toFixed(4)], ["lon", lon.toFixed(4)]];

export async function fillWeather(asked: WeatherAsked, help: FillHelp): Promise<WeatherCard> {
  const { place: askedFor, timeZone, sentAt } = asked;
  const found = await findPlace(help, askedFor, hoursFromUtc(offsetIn(timeZone, sentAt)), "en");
  if (!found) throw new CardRefusal(`place: "${askedFor}" was not found where the clock runs on ${timeZone}. Name the town with its country and give that town's own time_zone, or answer in text.`);
  const position = metPosition(found.position);
  const url = new URL(FORECAST);
  for (const [name, value] of position) url.searchParams.set(name!, value!);
  const [answer, ...sun] = await Promise.all([getJson(help, url, FORECAST_WITHIN_MS), sunOn(help, position, timeZone, sentAt), sunOn(help, position, timeZone, sentAt + DAY_MS)]);
  const forecast = readForecast(answer, sentAt);
  if (!forecast) throw new CardRefusal("The weather service gave no forecast for this place just now. Say so in text and make up no numbers.");
  const place = found.name ? [found.name, found.country].filter(Boolean).join(", ") : askedFor;
  return {
    kind: "weather", v: 1, ...asked, place,
    ...(place.toLowerCase() === askedFor.toLowerCase() ? {} : { askedFor }),
    now: forecast.now,
    steps: forecast.readings.map(({ at, hours, sky, night, temperature, rain }) => ({ at, hours, sky, ...(night ? { night } : {}), temperature, rain })),
    days: daysOf(forecast.readings, timeZone),
    sun: sun.flat().filter(({ at }) => at > sentAt && at <= sentAt + DAY_MS),
  };
}

export const weatherMaker = cardFilledByApp(weather, fillWeather);
