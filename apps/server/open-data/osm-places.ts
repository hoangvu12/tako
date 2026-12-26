import { isRecord } from "../../../packages/shared/json.ts";
import type { Position } from "../../../packages/shared/cards/places.ts";
import type { FillHelp } from "../cards/maker.ts";
import { getJson } from "./get.ts";

export type OsmTags = Record<string, string>;

export interface OsmPlace {
  page: string;
  position: Position;
  tags: OsmTags;
}

const QUERY = "https://overpass-api.de/api/interpreter";
const WITHIN_MS = 4_000;
const AROUND_METRES = 25_000;
const AT_ITS_POSITION_METRES = 300;
const SAME_PLACE_WITHIN_METRES = 1_000;
const MOST_ANSWERS = 400;
const PLACE_TAGS = ["tourism", "amenity", "historic", "shop", "leisure"];
const NOT_A_DESTINATION = ["parking", "parking_entrance", "bus_station", "ferry_terminal", "toilets", "information", "artwork", "bench"];
const STOP_TAGS = ["public_transport", "highway"];

const wordsOf = (name: string): string[] => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Overpass matches a letter with an accent only when asked for exactly that letter, so anything outside a to z may be any character. */
function patternFor(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const long = words.filter((word) => word.length > 3);
  const telling = long.length < 2 ? words : words.filter((word) => long.toSorted((a, b) => b.length - a.length).slice(0, 2).includes(word));
  return telling.map((word) => word.replace(/[^a-zA-Z0-9]/gu, ".")).join(long.length < 2 ? "." : ".*");
}

function closeness(name: string, { tags }: OsmPlace): number {
  const [asked, got] = [wordsOf(name), wordsOf(tags.name ?? "")];
  const shared = asked.filter((word) => got.includes(word)).length;
  if (!shared) return 0;
  const isDestination = PLACE_TAGS.some((key) => tags[key] !== undefined && !NOT_A_DESTINATION.includes(tags[key])) && !STOP_TAGS.some((key) => tags[key] !== undefined);
  return shared / Math.max(asked.length, got.length) + (isDestination ? 1 : 0) + (tags.wikidata ? 0.5 : 0);
}

export interface NamedPlace { name: string; position?: Position }

const METRES_A_DEGREE = 111_320;

function metresBetween(a: Position, b: Position): number {
  const east = (a.lon - b.lon) * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180);
  return Math.hypot(a.lat - b.lat, east) * METRES_A_DEGREE;
}

const named = (metres: number, { lat, lon }: Position, pattern: string): string => `nwr(around:${metres},${lat},${lon})["name"~"${pattern}",i];`;

export async function findNamedPlaces(help: FillHelp, wanted: readonly NamedPlace[], around: Position): Promise<(OsmPlace | undefined)[]> {
  const placed = wanted.filter(({ name, position }) => position && patternFor(name)).map(({ name, position }) => named(AT_ITS_POSITION_METRES, position!, patternFor(name)));
  const unplaced = wanted.filter(({ position }) => !position).map(({ name }) => patternFor(name)).filter(Boolean);
  if (!placed.length && !unplaced.length) return wanted.map(() => undefined);
  const url = new URL(QUERY);
  url.searchParams.set("data", `[out:json][timeout:3];(${placed.join("")}${unplaced.length ? named(AROUND_METRES, around, unplaced.join("|")) : ""});out tags center ${MOST_ANSWERS};`);
  const answer = await getJson(help, url, WITHIN_MS);
  const found: OsmPlace[] = [];
  for (const element of isRecord(answer) && Array.isArray(answer.elements) ? answer.elements as unknown[] : []) {
    if (!isRecord(element) || !isRecord(element.tags)) continue;
    const at = isRecord(element.center) ? element.center : element;
    if (typeof at.lat !== "number" || typeof at.lon !== "number") continue;
    found.push({
      page: `https://www.openstreetmap.org/${String(element.type)}/${String(element.id)}`,
      position: { lat: at.lat, lon: at.lon },
      tags: Object.fromEntries(Object.entries(element.tags).filter((tag): tag is [string, string] => typeof tag[1] === "string")),
    });
  }
  return wanted.map(({ name, position }) => {
    const pattern = patternFor(name);
    if (!pattern) return undefined;
    const itsName = new RegExp(pattern, "iu");
    const away = (place: OsmPlace): number => position ? metresBetween(position, place.position) : 0;
    return found.filter((place) => itsName.test(place.tags.name ?? "") && away(place) <= SAME_PLACE_WITHIN_METRES)
      .map((place) => ({ place, score: closeness(name, place) })).filter(({ score }) => score > 1)
      .sort((a, b) => b.score - away(b.place) / AT_ITS_POSITION_METRES - (a.score - away(a.place) / AT_ITS_POSITION_METRES))[0]?.place;
  });
}
