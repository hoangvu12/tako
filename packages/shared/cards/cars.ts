import { CardRefusal, type CardBase, type CardShape, type Money, type Rating, type Source, type Sourced } from "./card.ts";
import { moneyText, needed, readFields, readHttps, readList, readMoney, readNumber, readRating, readSource, readText, SOURCE_FIELDS, withoutUndefined, withSource } from "./read.ts";
import { inOrder, isGiven, readOneOf, readPlaceTime } from "./travel.ts";

export const GEARBOXES = ["automatic", "manual"] as const;

export interface Car {
  /** Names the car within its card, for the detail tab. */
  id: string;
  name: string;
  /** The page the offer was read on. */
  url: string;
  photo?: string;
  company?: string;
  seats?: number;
  doors?: number;
  bags?: number;
  gearbox?: (typeof GEARBOXES)[number];
  perDay?: Sourced<Money>;
  /** For the whole rental. */
  total?: Sourced<Money>;
  dueAtCounter?: Sourced<Money>;
}

export interface Counter {
  /** Names the counter within its card, for the detail tab. */
  id: string;
  name: string;
  url?: string;
  address?: string;
  photo?: string;
  phone?: string;
  /** One line per day or span of days, as the page words them. */
  hours?: string[];
  rating?: Sourced<Rating>;
}

interface Rental extends CardBase<"cars"> {
  place?: string;
  /** Day and clock time at the place, like "2027-01-10T10:00". */
  pickUp?: string;
  dropOff?: string;
}

export interface CarOffers extends Rental {
  cars: Car[];
  /** The one car as a short row. */
  compact?: true;
}

export interface CarCounters extends Rental {
  counters: Counter[];
}

export type CarsCard = CarOffers | CarCounters;

const MOST = 20;

function readCar(value: unknown, index: number, cardSource: Source | undefined, now: number): Car {
  const at = `cars[${index}]`;
  const fields = readFields(value, ["name", "url", "photo", "company", "seats", "doors", "bags", "gearbox", "per_day", "total", "due_at_counter", "source"], at);
  const source = readSource(fields.source, `${at}.source`, now) ?? cardSource;
  const priced = (name: "per_day" | "total" | "due_at_counter") => withSource(readMoney(fields[name], `${at}.${name}`), source, `${at}.${name}`);
  return withoutUndefined({
    id: String(index),
    name: needed(readText(fields.name, `${at}.name`, 120), `${at}.name`),
    url: needed(readHttps(fields.url, `${at}.url`), `${at}.url`),
    photo: readHttps(fields.photo, `${at}.photo`),
    company: readText(fields.company, `${at}.company`, 80),
    seats: readNumber(fields.seats, `${at}.seats`, { min: 1, max: 15, whole: true }),
    doors: readNumber(fields.doors, `${at}.doors`, { min: 2, max: 5, whole: true }),
    bags: readNumber(fields.bags, `${at}.bags`, { min: 0, max: 10, whole: true }),
    gearbox: readOneOf(fields.gearbox, `${at}.gearbox`, GEARBOXES),
    perDay: priced("per_day"),
    total: priced("total"),
    dueAtCounter: priced("due_at_counter"),
  });
}

function readCounter(value: unknown, index: number, cardSource: Source | undefined, now: number): Counter {
  const at = `counters[${index}]`;
  const fields = readFields(value, ["name", "url", "address", "photo", "phone", "hours", "rating", "source"], at);
  const source = readSource(fields.source, `${at}.source`, now) ?? cardSource;
  return withoutUndefined({
    id: String(index),
    name: needed(readText(fields.name, `${at}.name`, 200), `${at}.name`),
    url: readHttps(fields.url, `${at}.url`),
    address: readText(fields.address, `${at}.address`, 200),
    photo: readHttps(fields.photo, `${at}.photo`),
    phone: readText(fields.phone, `${at}.phone`, 40),
    hours: isGiven(fields.hours) ? readList(fields.hours, `${at}.hours`, 7).map((line, day) => needed(readText(line, `${at}.hours[${day}]`, 80), `${at}.hours[${day}]`)) : undefined,
    rating: withSource(readRating(fields.rating, `${at}.rating`), source, `${at}.rating`),
  });
}

export const cars: CardShape<CarsCard> = {
  fieldsHelp: `cars takes fields {cars or counters, place?, pick_up?, drop_off?, compact?, source?}. cars: 1 to ${MOST} offers of {name, url, photo?, company?, seats?, doors?, bags?, gearbox?, per_day?, total?, due_at_counter?, source?}. counters: 1 to ${MOST} rental desks of {name, url?, address?, photo?, phone?, hours?, rating?, source?}. Give cars or counters, not both. url: the https page the offer was read on; it opens when the person books. per_day, total and due_at_counter: {amount, currency}, like {"amount": 38, "currency": "USD"}, as the page prints them. gearbox: automatic or manual. hours: up to 7 lines like "Mon to Fri: 8 AM to 6 PM". rating: {value, count?}, value out of 5. pick_up and drop_off: the place's own clock, like "2027-01-10T10:00". compact: true shows one car as a short row, for a car you showed before. source: the page the prices and ratings were read on, ${SOURCE_FIELDS}; on the card it counts for every car or counter without its own.`,
  parse(value, now) {
    const fields = readFields(value, ["cars", "counters", "place", "pick_up", "drop_off", "compact", "source"], "fields");
    const source = readSource(fields.source, "source", now);
    const pickUp = readPlaceTime(fields.pick_up, "pick_up");
    const dropOff = readPlaceTime(fields.drop_off, "drop_off");
    inOrder(pickUp, dropOff, "drop_off");
    const rental = withoutUndefined({ kind: "cars" as const, v: 1 as const, sentAt: now, place: readText(fields.place, "place", 200), pickUp, dropOff });
    const compact = isGiven(fields.compact) && fields.compact !== false;
    if (isGiven(fields.cars) === isGiven(fields.counters)) throw new CardRefusal("fields: give cars or counters, one of the two.");
    if (isGiven(fields.counters)) {
      if (compact) throw new CardRefusal("compact: is for one car, not for counters.");
      return { ...rental, counters: readList(fields.counters, "counters", MOST).map((counter, index) => readCounter(counter, index, source, now)) };
    }
    const offers = readList(fields.cars, "cars", MOST).map((car, index) => readCar(car, index, source, now));
    if (compact && (fields.compact !== true || offers.length !== 1)) throw new CardRefusal("compact: must be true, with exactly one car.");
    return { ...rental, cars: offers, ...(compact ? { compact: true as const } : {}) };
  },
  text(card) {
    if ("counters" in card) return card.counters.map(({ name, address, url }) => `${[name, address].filter(Boolean).join(", ")}${url ? `: ${url}` : ""}`).join("\n");
    return card.cars.map(({ name, company, perDay, total, url }) =>
      `${name}${perDay ? `, ${moneyText(perDay, "en")}/day` : total ? `, ${moneyText(total, "en")} total` : ""}${company ? ` at ${company}` : ""}: ${url}`).join("\n");
  },
};
