import { isRecord } from "../json.ts";
import { CardRefusal, type CardBase, type CardShape, type Money, type Source, type Sourced } from "./card.ts";
import { moneyText, needed, readFields, readHttps, readList, readMoney, readNumber, readSource, readText, SOURCE_FIELDS, withoutUndefined, withSource } from "./read.ts";
import { isGiven, readDay, readPlaceTime } from "./travel.ts";

export interface Airport { /** As the airline writes it, like "LIS". */ code: string; name?: string }

export interface Segment {
  from: Airport;
  to: Airport;
  /** Day and clock time at that airport, like "2027-01-10T09:20". */
  depart: string;
  arrive: string;
  minutes?: number;
  /** Like "TP 210". */
  flight?: string;
  aircraft?: string;
}

export interface FlightOffer {
  /** Names the offer within its card. */
  id: string;
  airline: string;
  /** The airline's own site: its icon marks the offer. */
  airlineUrl?: string;
  /** The page the offer was read on. */
  url: string;
  fare?: string;
  total: Sourced<Money>;
  /** The whole trip, stops included. */
  minutes?: number;
  segments: Segment[];
  bags?: string;
  changes?: string;
  refunds?: string;
}

export interface FlightTab { label: string; offerIds: string[] }

export interface FlightsCard extends CardBase<"flights"> {
  from: string;
  to: string;
  /** Calendar days, like "2027-01-10". */
  date?: string;
  returnDate?: string;
  adults?: number;
  children?: number;
  cabin?: string;
  offers: FlightOffer[];
  /** The flights back; each total is the whole round trip's with that flight, and an offer's total the lowest round trip with it. */
  returns?: FlightOffer[];
  tabs?: FlightTab[];
  /** The one offer on its own, with its total and fare. */
  single?: true;
  /** What the single offer cost when it was shown before. */
  previousTotal?: Money;
}

const MOST_OFFERS = 24;
const MOST_SEGMENTS = 6;
const MOST_TABS = 4;
const NO_PRICES = "No prices: give the schedule as text with links.";

function readAirport(value: unknown, at: string): Airport {
  if (typeof value === "string") return { code: needed(readText(value, at, 40), at) };
  const fields = readFields(value, ["code", "name"], at);
  return withoutUndefined({ code: needed(readText(fields.code, `${at}.code`, 40), `${at}.code`), name: readText(fields.name, `${at}.name`, 120) });
}

function readSegment(value: unknown, at: string): Segment {
  const fields = readFields(value, ["from", "to", "depart", "arrive", "minutes", "flight", "aircraft"], at);
  return withoutUndefined({
    from: readAirport(needed(fields.from ?? undefined, `${at}.from`), `${at}.from`),
    to: readAirport(needed(fields.to ?? undefined, `${at}.to`), `${at}.to`),
    depart: needed(readPlaceTime(fields.depart, `${at}.depart`), `${at}.depart`),
    arrive: needed(readPlaceTime(fields.arrive, `${at}.arrive`), `${at}.arrive`),
    minutes: readNumber(fields.minutes, `${at}.minutes`, { min: 1, max: 3_000, whole: true }),
    flight: readText(fields.flight, `${at}.flight`, 20),
    aircraft: readText(fields.aircraft, `${at}.aircraft`, 60),
  });
}

function readOffer(value: unknown, at: string, id: string, cardSource: Source | undefined, now: number): FlightOffer {
  const fields = readFields(value, ["airline", "airline_url", "url", "fare", "total", "minutes", "segments", "bags", "changes", "refunds", "source"], at);
  const source = readSource(fields.source, `${at}.source`, now) ?? cardSource;
  return withoutUndefined({
    id,
    airline: needed(readText(fields.airline, `${at}.airline`, 80), `${at}.airline`),
    airlineUrl: readHttps(fields.airline_url, `${at}.airline_url`),
    url: needed(readHttps(fields.url, `${at}.url`), `${at}.url`),
    fare: readText(fields.fare, `${at}.fare`, 60),
    total: needed(withSource(readMoney(fields.total, `${at}.total`), source, `${at}.total`), `${at}.total`),
    minutes: readNumber(fields.minutes, `${at}.minutes`, { min: 1, max: 6_000, whole: true }),
    segments: readList(fields.segments, `${at}.segments`, MOST_SEGMENTS).map((segment, index) => readSegment(segment, `${at}.segments[${index}]`)),
    bags: readText(fields.bags, `${at}.bags`, 80),
    changes: readText(fields.changes, `${at}.changes`, 80),
    refunds: readText(fields.refunds, `${at}.refunds`, 80),
  });
}

function readTab(value: unknown, at: string, offers: FlightOffer[]): FlightTab {
  const fields = readFields(value, ["label", "offers"], at);
  const offerIds = readList(fields.offers, `${at}.offers`, MOST_OFFERS).map((position, index) =>
    offers[needed(readNumber(position, `${at}.offers[${index}]`, { min: 1, max: offers.length, whole: true }), `${at}.offers[${index}]`) - 1]!.id);
  return { label: needed(readText(fields.label, `${at}.label`, 24), `${at}.label`), offerIds };
}

const unpriced = (offers: unknown): boolean => Array.isArray(offers) && offers.some((offer) => isRecord(offer) && !isGiven(offer.total));

export const stopsOf = ({ segments }: FlightOffer): number => segments.length - 1;

export const flights: CardShape<FlightsCard> = {
  fieldsHelp: `flights takes fields {from, to, offers, date?, return_date?, adults?, children?, cabin?, tabs?, returns?, single?, previous_total?, source?}. Every offer needs its total: without prices, answer in text with links instead. from and to: the places as the person said them. offers: 1 to ${MOST_OFFERS} of {airline, url, total, segments, airline_url?, fare?, minutes?, bags?, changes?, refunds?, source?}; three show, the rest behind "More flights". url: the https page the offer was read on; it opens when the person books. total: {amount, currency} for all travelers, like {"amount": 184, "currency": "USD"}. segments: 1 to ${MOST_SEGMENTS} flights in order, each {from, to, depart, arrive, minutes?, flight?, aircraft?}; from and to are {code, name?} or a code like "LIS"; depart and arrive are that airport's own clock, like "2027-01-10T09:20". minutes on the offer: the whole trip, stops included. airline_url: the airline's own https site, for its icon. bags, changes, refunds: a few words each, like "1 carry-on, no checked bag". tabs: 2 to ${MOST_TABS} of {label, offers}, offers being positions in the list starting at 1, like {"label": "Cheapest", "offers": [2, 1]}. returns: the flights back, shaped like offers, each total being the round trip's total with that flight; an offer's total is then the lowest round trip with that flight out. Every total in one currency. single: true shows one offer on its own; previous_total there is what it cost before. date and return_date: days like "2027-01-10". source: the page the prices were read on, ${SOURCE_FIELDS}; on the card it counts for every offer without its own.`,
  parse(value, now) {
    const fields = readFields(value, ["from", "to", "offers", "date", "return_date", "adults", "children", "cabin", "tabs", "returns", "single", "previous_total", "source"], "fields");
    if (unpriced(fields.offers) || unpriced(fields.returns)) throw new CardRefusal(NO_PRICES);
    const source = readSource(fields.source, "source", now);
    const date = readDay(fields.date, "date");
    const returnDate = readDay(fields.return_date, "return_date");
    if (date && returnDate && returnDate < date) throw new CardRefusal("return_date: must not be before date.");
    const offers = readList(fields.offers, "offers", MOST_OFFERS).map((offer, index) => readOffer(offer, `offers[${index}]`, String(index), source, now));
    const returns = isGiven(fields.returns) ? readList(fields.returns, "returns", MOST_OFFERS).map((offer, index) => readOffer(offer, `returns[${index}]`, `back-${index}`, source, now)) : undefined;
    if (new Set([...offers, ...(returns ?? [])].map(({ total }) => total.currency)).size > 1) throw new CardRefusal("total: give every total in one currency, the one the page shows.");
    const tabs = isGiven(fields.tabs) ? readList(fields.tabs, "tabs", MOST_TABS).map((tab, index) => readTab(tab, `tabs[${index}]`, offers)) : undefined;
    if (tabs?.length === 1) throw new CardRefusal("tabs: give at least two, or none.");
    const single = isGiven(fields.single) && fields.single !== false;
    if (single && (fields.single !== true || offers.length !== 1 || returns || tabs)) throw new CardRefusal("single: must be true, with exactly one offer and no tabs or returns.");
    const previousTotal = readMoney(fields.previous_total, "previous_total");
    if (previousTotal && (!single || previousTotal.currency !== offers[0]!.total.currency)) throw new CardRefusal("previous_total: goes with single, in the total's currency.");
    return withoutUndefined({
      kind: "flights" as const, v: 1 as const, sentAt: now,
      from: needed(readText(fields.from, "from", 200), "from"),
      to: needed(readText(fields.to, "to", 200), "to"),
      date, returnDate,
      adults: readNumber(fields.adults, "adults", { min: 1, max: 9, whole: true }),
      children: readNumber(fields.children, "children", { min: 1, max: 8, whole: true }),
      cabin: readText(fields.cabin, "cabin", 40),
      offers, returns, tabs,
      single: single ? true as const : undefined,
      previousTotal,
    });
  },
  text: ({ from, to, offers }) => [`${from} to ${to}`, ...offers.map((offer) => {
    const first = offer.segments[0]!;
    const stops = stopsOf(offer);
    return `${offer.airline}, ${first.depart.replace("T", " ")}, ${stops === 0 ? "nonstop" : stops === 1 ? "1 stop" : `${stops} stops`}, ${moneyText(offer.total, "en")}: ${offer.url}`;
  })].join("\n"),
};
