import type { FlightOffer, FlightsCard, Segment } from "../../../../packages/shared/cards/flights";

const justNow = Date.now() - 5 * 60_000;
const yesterday = Date.now() - 26 * 3_600_000;

const SEARCH = "https://www.google.com/travel/flights?q=flights%20from%20lisbon%20to%20new%20york";
const LIS = { code: "LIS", name: "Humberto Delgado Airport" };
const JFK = { code: "JFK", name: "John F. Kennedy International Airport" };
const EWR = { code: "EWR", name: "Newark Liberty International Airport" };
const LHR = { code: "LHR", name: "Heathrow Airport" };
const MAD = { code: "MAD", name: "Adolfo Suárez Madrid–Barajas Airport" };

interface Listing { airline: string; site?: string; amount: number; minutes?: number; segments: Segment[]; fare?: string; bags?: string; changes?: string; refunds?: string }

const priced = (readAt: number) => ({ airline, site, amount, ...rest }: Listing, index: number, _all: Listing[], prefix = ""): FlightOffer => ({
  id: `${prefix}${index}`, airline, ...(site ? { airlineUrl: `https://www.${site}` } : {}), url: `${SEARCH}&offer=${prefix}${index}`,
  total: { amount, currency: "USD", source: { name: "google.com", url: SEARCH, readAt } }, ...rest,
});

const ECONOMY = { fare: "Economy Classic", bags: "1 carry-on, 1 checked bag", changes: "Change for a fee", refunds: "Not refundable" };

const TAP: Listing = { airline: "TAP Air Portugal", site: "flytap.com", amount: 412, minutes: 505, ...ECONOMY,
  segments: [{ from: LIS, to: JFK, depart: "2027-01-10T17:05", arrive: "2027-01-10T20:30", minutes: 505, flight: "TP 209", aircraft: "Airbus A330-900neo" }] };
const UNITED: Listing = { airline: "United", site: "united.com", amount: 448, minutes: 500, fare: "Economy", bags: "1 carry-on, no checked bag",
  segments: [{ from: LIS, to: EWR, depart: "2027-01-10T11:10", arrive: "2027-01-10T14:30", minutes: 500, flight: "UA 65", aircraft: "Boeing 767-300" }] };
const DELTA: Listing = { airline: "Delta", site: "delta.com", amount: 463, minutes: 510, ...ECONOMY, fare: "Main",
  segments: [{ from: LIS, to: JFK, depart: "2027-01-10T12:45", arrive: "2027-01-10T16:15", minutes: 510, flight: "DL 273", aircraft: "Boeing 767-400" }] };
const BRITISH: Listing = { airline: "British Airways", site: "britishairways.com", amount: 389, minutes: 720, ...ECONOMY, fare: "Economy Basic", bags: "1 carry-on, no checked bag",
  segments: [
    { from: LIS, to: LHR, depart: "2027-01-10T07:35", arrive: "2027-01-10T10:20", minutes: 165, flight: "BA 501", aircraft: "Airbus A320" },
    { from: LHR, to: JFK, depart: "2027-01-10T11:55", arrive: "2027-01-10T14:35", minutes: 460, flight: "BA 117", aircraft: "Boeing 777-200" },
  ] };
const IBERIA: Listing = { airline: "Iberia", site: "iberia.com", amount: 371, minutes: 815, ...ECONOMY,
  segments: [
    { from: LIS, to: MAD, depart: "2027-01-10T06:15", arrive: "2027-01-10T08:35", minutes: 80, flight: "IB 3103", aircraft: "Airbus A320neo" },
    { from: MAD, to: JFK, depart: "2027-01-10T12:10", arrive: "2027-01-10T14:50", minutes: 520, flight: "IB 6251", aircraft: "Airbus A330-200" },
  ] };
const LATE: Listing = { airline: "TAP Air Portugal", site: "flytap.com", amount: 437, minutes: 500, ...ECONOMY,
  segments: [{ from: LIS, to: EWR, depart: "2027-01-10T10:30", arrive: "2027-01-10T13:50", minutes: 500, flight: "TP 201", aircraft: "Airbus A321LR" }] };
const OVERNIGHT: Listing = { airline: "Compagnie Nationale Royal Air Maroc Express", amount: 345.5,
  segments: [
    { from: LIS, to: { code: "CMN" }, depart: "2027-01-10T19:40", arrive: "2027-01-10T21:15", flight: "AT 983" },
    { from: { code: "CMN" }, to: MAD, depart: "2027-01-11T06:50", arrive: "2027-01-11T09:40", flight: "AT 970" },
    { from: MAD, to: JFK, depart: "2027-01-11T12:10", arrive: "2027-01-11T14:50", flight: "IB 6251" },
  ] };

const BACK_TAP: Listing = { ...TAP, amount: 798, minutes: 400, segments: [{ from: JFK, to: LIS, depart: "2027-01-17T22:30", arrive: "2027-01-18T10:10", minutes: 400, flight: "TP 210", aircraft: "Airbus A330-900neo" }] };
const BACK_DELTA: Listing = { ...DELTA, amount: 846, minutes: 405, segments: [{ from: JFK, to: LIS, depart: "2027-01-17T19:25", arrive: "2027-01-18T07:10", minutes: 405, flight: "DL 272", aircraft: "Boeing 767-400" }] };

const SEVEN = [TAP, UNITED, DELTA, BRITISH, IBERIA, LATE, OVERNIGHT];
const TRIP = { kind: "flights" as const, v: 1 as const, sentAt: justNow, from: "Lisbon", to: "New York", date: "2027-01-10", adults: 1, cabin: "Economy" };
const offers = (listings: Listing[], readAt = justNow): FlightOffer[] => listings.map(priced(readAt));
const TABS = [{ label: "Best", offerIds: ["0", "1", "2", "3", "4", "5", "6"] }, { label: "Cheapest", offerIds: ["6", "4", "3", "0", "5", "1", "2"] }, { label: "Fastest", offerIds: ["1", "5", "0", "2"] }];

export const flights: FlightsCard[] = [
  { ...TRIP, offers: offers(SEVEN), tabs: TABS },
  { ...TRIP, offers: offers([BRITISH, TAP, DELTA]), tabs: [{ label: "Best", offerIds: ["0", "1", "2"] }, { label: "Cheapest", offerIds: ["0", "1", "2"] }] },
  { ...TRIP, adults: 2, returnDate: "2027-01-17", offers: offers([{ ...TAP, amount: 798 }, { ...DELTA, amount: 822 }]), returns: [BACK_TAP, BACK_DELTA].map((listing, index, all) => priced(justNow)(listing, index, all, "back-")), tabs: [{ label: "Best", offerIds: ["0", "1"] }, { label: "Cheapest", offerIds: ["0", "1"] }] },
  { ...TRIP, offers: offers([TAP]), single: true },
  { ...TRIP, offers: offers([{ ...TAP, amount: 436 }]), single: true, previousTotal: { amount: 412, currency: "USD" } },
  { ...TRIP, offers: offers([OVERNIGHT, IBERIA]) },
  { ...TRIP, offers: offers([UNITED]) },
  { ...TRIP, offers: offers([TAP, UNITED, DELTA], yesterday), tabs: [{ label: "Best", offerIds: ["0", "1", "2"] }, { label: "Cheapest", offerIds: ["0", "1", "2"] }] },
  { ...TRIP, offers: offers([{ airline: OVERNIGHT.airline, amount: 345.5, segments: OVERNIGHT.segments }], yesterday), single: true },
];
