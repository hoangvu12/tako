import { CardRefusal, type CardBase, type CardShape, type Money, type Rating, type Source, type Sourced } from "./card.ts";
import { readPosition, type Position } from "./places.ts";
import { isGiven, moneyText, needed, readFields, readHttps, readList, readMoney, readNumber, readRating, readSource, readText, SOURCE_FIELDS, withoutUndefined, withSource } from "./read.ts";
import { inOrder, readDay } from "./travel.ts";

export interface Hotel {
  /** Names the hotel within its card, for the detail tab. */
  id: string;
  name: string;
  /** The page the offer was read on. */
  url: string;
  photo?: string;
  /** The part of town, or the town. */
  place?: string;
  address?: string;
  /** Where its price shows on the card's map. */
  position?: Position;
  perNight?: Sourced<Money>;
  /** For the whole stay. */
  total?: Sourced<Money>;
  rating?: Sourced<Rating>;
  /** The page said no room is left for these dates. */
  soldOut?: true;
}

export interface HotelsCard extends CardBase<"hotels"> {
  place?: string;
  /** Calendar days, like "2027-01-10". */
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  children?: number;
  rooms?: number;
  hotels: Hotel[];
  /** The one hotel as a short row. */
  compact?: true;
}

const MOST = 20;

function readHotel(value: unknown, index: number, cardSource: Source | undefined, now: number): Hotel {
  const at = `hotels[${index}]`;
  const fields = readFields(value, ["name", "url", "photo", "place", "address", "position", "per_night", "total", "rating", "sold_out", "source"], at);
  const source = readSource(fields.source, `${at}.source`, now) ?? cardSource;
  if (isGiven(fields.sold_out) && typeof fields.sold_out !== "boolean") throw new CardRefusal(`${at}.sold_out: must be true or false.`);
  return withoutUndefined({
    id: String(index),
    name: needed(readText(fields.name, `${at}.name`, 200), `${at}.name`),
    url: needed(readHttps(fields.url, `${at}.url`), `${at}.url`),
    photo: readHttps(fields.photo, `${at}.photo`),
    place: readText(fields.place, `${at}.place`, 80),
    address: readText(fields.address, `${at}.address`, 200),
    position: readPosition(fields.position, `${at}.position`),
    perNight: withSource(readMoney(fields.per_night, `${at}.per_night`), source, `${at}.per_night`),
    total: withSource(readMoney(fields.total, `${at}.total`), source, `${at}.total`),
    rating: withSource(readRating(fields.rating, `${at}.rating`), source, `${at}.rating`),
    soldOut: fields.sold_out === true ? true as const : undefined,
  });
}

export const hotels: CardShape<HotelsCard> = {
  fieldsHelp: `hotels takes fields {hotels, place?, check_in?, check_out?, adults?, children?, rooms?, compact?, source?}. hotels: 1 to ${MOST} of {name, url, photo?, place?, address?, position?, per_night?, total?, rating?, sold_out?, source?}; the first four show, the rest open from "See all". position: {lat, lon} when the page gives it; hotels with one can be seen on a map. url: the https page the offer was read on; it opens when the person books. per_night and total: {amount, currency}, like {"amount": 109, "currency": "USD"}, as the page prints them. rating: {value, count?}, the guest score out of 5 (halve a score out of 10). place on a hotel: its part of town. sold_out: true when the page says no room is left. check_in and check_out: days like "2027-01-10". compact: true shows one hotel as a short row, for a hotel you showed before. source: the page the prices and ratings were read on, ${SOURCE_FIELDS}; on the card it counts for every hotel without its own.`,
  parse(value, now) {
    const fields = readFields(value, ["hotels", "place", "check_in", "check_out", "adults", "children", "rooms", "compact", "source"], "fields");
    const source = readSource(fields.source, "source", now);
    const checkIn = readDay(fields.check_in, "check_in");
    const checkOut = readDay(fields.check_out, "check_out");
    inOrder(checkIn, checkOut, "check_out");
    const list = readList(fields.hotels, "hotels", MOST).map((hotel, index) => readHotel(hotel, index, source, now));
    const compact = isGiven(fields.compact) && fields.compact !== false;
    if (compact && (fields.compact !== true || list.length !== 1)) throw new CardRefusal("compact: must be true, with exactly one hotel.");
    return withoutUndefined({
      kind: "hotels" as const, v: 1 as const, sentAt: now,
      place: readText(fields.place, "place", 200), checkIn, checkOut,
      adults: readNumber(fields.adults, "adults", { min: 1, max: 16, whole: true }),
      children: readNumber(fields.children, "children", { min: 1, max: 8, whole: true }),
      rooms: readNumber(fields.rooms, "rooms", { min: 1, max: 8, whole: true }),
      hotels: list,
      compact: compact ? true as const : undefined,
    });
  },
  text: ({ hotels: list }) => list.map(({ name, perNight, soldOut, url }) =>
    `${name}${soldOut ? ", not available" : perNight ? `, ${moneyText(perNight, "en")}/night` : ""}: ${url}`).join("\n"),
};
