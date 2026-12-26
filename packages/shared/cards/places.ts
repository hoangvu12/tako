import { CardRefusal, type CardBase, type CardShape, type Rating, type Source, type Sourced } from "./card.ts";
import { readOpeningHours, type OpeningHours } from "./places-hours.ts";
import { needed, readFields, readHttps, readList, readNumber, readRating, readSource, readText, SOURCE_FIELDS, withoutUndefined, withSource } from "./read.ts";

export const PLACE_CATEGORIES = ["food", "cafe", "bar", "museum", "arts", "landmark", "park", "shopping", "lodging", "entertainment", "transit", "other"] as const;
export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

export interface Position { lat: number; lon: number }

export interface PlacePhoto {
  url: string;
  /** Who made a photo from an open collection, under which licence, and its page there. */
  credit?: { author: string; licence: string; page: string };
}

export interface Place {
  /** Names the place within its card, for the detail tab. */
  id: string;
  name: string;
  address?: string;
  position?: Position;
  category?: PlaceCategory;
  /** The bot's own word for what the place is, like "Seafood". */
  label?: string;
  /** The place's own page. */
  url?: string;
  phone?: string;
  note?: string;
  photo?: PlacePhoto;
  rating?: Sourced<Rating>;
  /** 0 is free, 4 the dearest. */
  priceLevel?: Sourced<{ level: number }>;
  hours?: Sourced<OpeningHours>;
}

export interface PlacesCard extends CardBase<"places"> {
  /** Rows or a strip, without the map. */
  list?: true;
  /** The IANA zone the places are in, like "Europe/Lisbon". Open or closed is only said with it. */
  timeZone?: string;
  places: Place[];
}

const MAX_PLACES = 20;

function readPosition(value: unknown, at: string): Position | undefined {
  if (value === undefined || value === null) return undefined;
  const { lat, lon } = readFields(value, ["lat", "lon"], at);
  return {
    lat: needed(readNumber(lat, `${at}.lat`, { min: -85, max: 85 }), `${at}.lat`),
    lon: needed(readNumber(lon, `${at}.lon`, { min: -180, max: 180 }), `${at}.lon`),
  };
}

function readCategory(value: unknown, at: string): PlaceCategory | undefined {
  if (value === undefined || value === null) return undefined;
  if (!(PLACE_CATEGORIES as readonly unknown[]).includes(value)) throw new CardRefusal(`${at}: must be one of ${PLACE_CATEGORIES.join(", ")}.`);
  return value as PlaceCategory;
}

function readHours(value: unknown, at: string): OpeningHours | undefined {
  const words = readText(value, at, 400);
  if (words === undefined) return undefined;
  const hours = readOpeningHours(words);
  if (!hours) throw new CardRefusal(`${at}: write them like "Mo-Fr 09:00-18:00; Sa 10:00-14:00; Su off; Dec 25 off", or leave ${at} out.`);
  return hours;
}

function readTimeZone(value: unknown): string | undefined {
  const zone = readText(value, "time_zone", 64);
  if (zone === undefined) return undefined;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    throw new CardRefusal('time_zone: must be an IANA zone like "Europe/Lisbon".');
  }
}

function readPlace(value: unknown, index: number, cardSource: Source | undefined, now: number): Place {
  const at = `places[${index}]`;
  const fields = readFields(value, ["name", "address", "position", "category", "label", "url", "phone", "note", "photo", "rating", "price_level", "hours", "source"], at);
  const source = readSource(fields.source, `${at}.source`, now) ?? cardSource;
  const address = readText(fields.address, `${at}.address`, 200);
  const position = readPosition(fields.position, `${at}.position`);
  if (!address && !position) throw new CardRefusal(`${at}: needs an address or a position.`);
  const level = readNumber(fields.price_level, `${at}.price_level`, { min: 0, max: 4, whole: true });
  const photo = readHttps(fields.photo, `${at}.photo`);
  return withoutUndefined({
    id: String(index),
    name: needed(readText(fields.name, `${at}.name`, 120), `${at}.name`),
    address, position,
    category: readCategory(fields.category, `${at}.category`),
    label: readText(fields.label, `${at}.label`, 40),
    url: readHttps(fields.url, `${at}.url`),
    phone: readText(fields.phone, `${at}.phone`, 40),
    note: readText(fields.note, `${at}.note`, 200),
    photo: photo === undefined ? undefined : { url: photo },
    rating: withSource(readRating(fields.rating, `${at}.rating`), source, `${at}.rating`),
    priceLevel: withSource(level === undefined ? undefined : { level }, source, `${at}.price_level`),
    hours: withSource(readHours(fields.hours, `${at}.hours`), source, `${at}.hours`),
  });
}

export const places: CardShape<PlacesCard> = {
  fieldsHelp: `places takes fields {places, time_zone?, layout?, source?}. places: 1 to ${MAX_PLACES} of {name, address?, position?, category?, label?, url?, phone?, note?, photo?, rating?, price_level?, hours?, source?}; each needs an address or a position {lat, lon}. The app looks up the position, opening hours and a free photo itself where open map data has them, so give only what you read. category: one of ${PLACE_CATEGORIES.join(", ")}. label: your own word for the place, like "Seafood". rating: {value, count?}, value out of 5. price_level: 0 (free) to 4. hours: like "Mo-Fr 09:00-18:00; Sa 10:00-14:00; Su off". source: the page the rating, price_level and hours were read on, ${SOURCE_FIELDS}; on the card it counts for every place without its own. time_zone: the IANA zone the places are in, like "Europe/Lisbon"; Open or Closed shows only with it. layout: "list" for rows without the map. url and photo: https.`,
  parse(value, now) {
    const fields = readFields(value, ["places", "time_zone", "layout", "source"], "fields");
    const source = readSource(fields.source, "source", now);
    if (fields.layout !== undefined && fields.layout !== null && fields.layout !== "list" && fields.layout !== "map") throw new CardRefusal('layout: must be "map" or "list".');
    return withoutUndefined({
      kind: "places" as const, v: 1 as const, sentAt: now,
      list: fields.layout === "list" ? true as const : undefined,
      timeZone: readTimeZone(fields.time_zone),
      places: readList(fields.places, "places", MAX_PLACES).map((place, index) => readPlace(place, index, source, now)),
    });
  },
  text({ places: found }) {
    return found.map(({ name, address, label, url }) => `- ${[name, label, address].filter(Boolean).join(", ")}${url ? `: ${url}` : ""}`).join("\n");
  },
};
