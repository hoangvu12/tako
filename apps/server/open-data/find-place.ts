import { isRecord } from "../../../packages/shared/json.ts";
import type { Position } from "../../../packages/shared/cards/places.ts";
import type { FillHelp } from "../cards/maker.ts";
import { getJson } from "./get.ts";

export interface FoundPlace {
  position: Position;
  name?: string;
}

const SEARCH = "https://photon.komoot.io/api/";
const WITHIN_MS = 2_500;

/** Where OpenStreetMap has a place or an address written in words, like "Lisbon" or "Largo da Sé, Lisbon". The public
 * service refuses a caller after a few requests in a row: ask once for a card, never once for each thing on it. */
export async function findPlace(help: FillHelp, words: string): Promise<FoundPlace | undefined> {
  const url = new URL(SEARCH);
  url.searchParams.set("q", words);
  url.searchParams.set("limit", "1");
  const answer = await getJson(help, url, WITHIN_MS);
  const [feature] = isRecord(answer) && Array.isArray(answer.features) ? answer.features as unknown[] : [];
  if (!isRecord(feature) || !isRecord(feature.geometry) || !isRecord(feature.properties)) return undefined;
  const [lon, lat] = Array.isArray(feature.geometry.coordinates) ? feature.geometry.coordinates as unknown[] : [];
  if (typeof lat !== "number" || typeof lon !== "number") return undefined;
  const { name } = feature.properties;
  return { position: { lat, lon }, ...(typeof name === "string" ? { name } : {}) };
}
