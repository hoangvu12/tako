import { isRecord } from "../../../packages/shared/json.ts";
import type { Position } from "../../../packages/shared/cards/places.ts";
import type { FillHelp } from "../cards/maker.ts";
import { getJson } from "./get.ts";

export interface FoundPlace {
  position: Position;
  name?: string;
  country?: string;
}

const SEARCH = "https://photon.komoot.io/api/";
const WITHIN_MS = 2_500;
const DEGREES_AN_HOUR = 15;
const CLOCK_FROM_SUN_HOURS = 3.5;
const MATCHES_TO_CHOOSE_FROM = 5;

function placeOf(feature: unknown): FoundPlace[] {
  if (!isRecord(feature) || !isRecord(feature.geometry) || !isRecord(feature.properties)) return [];
  const [lon, lat] = Array.isArray(feature.geometry.coordinates) ? feature.geometry.coordinates as unknown[] : [];
  if (typeof lat !== "number" || typeof lon !== "number") return [];
  const { name, country } = feature.properties;
  return [{ position: { lat, lon }, ...(typeof name === "string" ? { name } : {}), ...(typeof country === "string" ? { country } : {}) }];
}

function clockFromSunHours(lon: number, hoursFromUtc: number): number {
  const apart = Math.abs(lon / DEGREES_AN_HOUR - hoursFromUtc) % 24;
  return Math.min(apart, 24 - apart);
}

/** photon.komoot.io answers 503 after about eight requests in two seconds and then refuses the caller for a while
 * (seen December 2026): ask once for a card, never once for each thing on it. Its bbox cannot cross the 180th meridian.
 * It names places in their own language and script unless asked with lang, which takes en, de or fr. */
export async function findPlace(help: FillHelp, words: string, hoursFromUtc?: number, namesIn?: "en" | "de" | "fr"): Promise<FoundPlace | undefined> {
  const url = new URL(SEARCH);
  url.searchParams.set("q", words);
  url.searchParams.set("limit", String(hoursFromUtc === undefined ? 1 : MATCHES_TO_CHOOSE_FROM));
  if (hoursFromUtc !== undefined) {
    const west = (hoursFromUtc - CLOCK_FROM_SUN_HOURS) * DEGREES_AN_HOUR;
    const east = (hoursFromUtc + CLOCK_FROM_SUN_HOURS) * DEGREES_AN_HOUR;
    if (west >= -180 && east <= 180) url.searchParams.set("bbox", `${west},-90,${east},90`);
  }
  if (namesIn) url.searchParams.set("lang", namesIn);
  const answer = await getJson(help, url, WITHIN_MS);
  const found = isRecord(answer) && Array.isArray(answer.features) ? (answer.features as unknown[]).flatMap(placeOf) : [];
  return found.find(({ position }) => hoursFromUtc === undefined || clockFromSunHours(position.lon, hoursFromUtc) <= CLOCK_FROM_SUN_HOURS);
}
