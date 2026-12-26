import { CardRefusal, type CardBase, type CardShape, type Money, type Source, type Sourced } from "./card.ts";
import { moneyText, needed, readFields, readHttps, readList, readMoney, readSource, readText, SOURCE_FIELDS, withoutUndefined, withSource } from "./read.ts";

export const EVENT_CATEGORIES = ["film", "music", "sports", "stage", "other"] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export interface EventListing {
  /** Names the listing within its card, for the detail tab. */
  id: string;
  name: string;
  /** The page it is listed on. */
  url: string;
  category?: EventCategory;
  /** YYYY-MM-DD, at the venue. */
  date?: string;
  /** YYYY-MM-DD, the last day of a run. */
  endDate?: string;
  /** HH:MM on a 24-hour clock, at the venue. */
  time?: string;
  venue?: string;
  photo?: string;
  note?: string;
  /** The lowest price read; 0 is free entry. */
  price?: Sourced<Money>;
}

export interface EventsCard extends CardBase<"events"> {
  events: EventListing[];
}

const MAX_EVENTS = 8;

function readCategory(value: unknown, at: string): EventCategory | undefined {
  if (value === undefined || value === null) return undefined;
  if (!(EVENT_CATEGORIES as readonly unknown[]).includes(value)) throw new CardRefusal(`${at}: must be one of ${EVENT_CATEGORIES.join(", ")}.`);
  return value as EventCategory;
}

function readDate(value: unknown, at: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || Number.isNaN(Date.parse(value))) throw new CardRefusal(`${at}: must be a date like "2027-01-26".`);
  return value;
}

function readClock(value: unknown, at: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/u.test(value)) throw new CardRefusal(`${at}: must be a 24-hour time like "19:30".`);
  return value;
}

function readEvent(value: unknown, index: number, cardSource: Source | undefined, now: number): EventListing {
  const at = `events[${index}]`;
  const fields = readFields(value, ["name", "url", "category", "date", "end_date", "time", "venue", "photo", "note", "price", "source"], at);
  const source = readSource(fields.source, `${at}.source`, now) ?? cardSource;
  const date = readDate(fields.date, `${at}.date`);
  const endDate = readDate(fields.end_date, `${at}.end_date`);
  const time = readClock(fields.time, `${at}.time`);
  if (!date && (endDate || time)) throw new CardRefusal(`${at}: end_date and time need a date.`);
  if (date && endDate && endDate < date) throw new CardRefusal(`${at}.end_date: must not be before date.`);
  return withoutUndefined({
    id: String(index),
    name: needed(readText(fields.name, `${at}.name`, 160), `${at}.name`),
    url: needed(readHttps(fields.url, `${at}.url`), `${at}.url`),
    category: readCategory(fields.category, `${at}.category`),
    date, endDate: endDate === date ? undefined : endDate, time,
    venue: readText(fields.venue, `${at}.venue`, 80),
    photo: readHttps(fields.photo, `${at}.photo`),
    note: readText(fields.note, `${at}.note`, 200),
    price: withSource(readMoney(fields.price, `${at}.price`), source, `${at}.price`),
  });
}

export const events: CardShape<EventsCard> = {
  fieldsHelp: `events takes fields {events, source?}. events: 1 to ${MAX_EVENTS} of {name, url, category?, date?, end_date?, time?, venue?, photo?, note?, price?, source?}, each read off a page you opened. url: the page of that event, https. category: one of ${EVENT_CATEGORIES.join(", ")}; a card of only films shows posters. date and end_date: like "2027-01-26", end_date for a run of days. time: when it starts at the venue, like "19:30". photo: https, from the page itself. price: the lowest price on the page, {amount, currency}, like {"amount": 25, "currency": "EUR"}; amount 0 for free entry; leave it out if the page gives none. source: the page the price was read on, ${SOURCE_FIELDS}; on the card it counts for every event without its own.`,
  parse(value, now) {
    const fields = readFields(value, ["events", "source"], "fields");
    const source = readSource(fields.source, "source", now);
    return { kind: "events", v: 1, sentAt: now, events: readList(fields.events, "events", MAX_EVENTS).map((event, index) => readEvent(event, index, source, now)) };
  },
  text({ events: listed }) {
    return listed.map(({ name, date, endDate, time, venue, price, url }) => {
      const when = date && [endDate ? `${date} to ${endDate}` : date, time].filter(Boolean).join(" ");
      const cost = price && (price.amount === 0 ? "free" : moneyText(price, "en"));
      return `- ${[name, when, venue, cost].filter(Boolean).join(", ")}: ${url}`;
    }).join("\n");
  },
};
