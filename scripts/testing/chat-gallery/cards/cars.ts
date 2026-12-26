import type { Car, CarsCard, Counter } from "../../../../packages/shared/cards/cars";

const justNow = Date.now() - 5 * 60_000;
const yesterday = Date.now() - 26 * 3_600_000;

const SIXT = "https://www.sixt.com/car-rental/portugal/lisbon/lisbon-airport-shuttle/";
const photoOf = (file: string) => `https://www.sixt.com/fileadmin2/files/global/sideview/user_upload/fleet/png/1050x600/${file}.png`;

interface Offer { name: string; photo?: string; seats?: number; total?: number; perDay?: number; atCounter?: number; company?: string; url?: string; doors?: number; bags?: number; gearbox?: Car["gearbox"] }

function offered({ name, photo, seats, total, perDay, atCounter, company = "Sixt", url = SIXT, doors, bags, gearbox }: Offer, readAt: number): Omit<Car, "id"> {
  const source = { name: new URL(url).hostname.replace(/^www\./, ""), url, readAt };
  const money = (amount: number | undefined) => amount === undefined ? undefined : { amount, currency: "USD", source };
  const priced = { perDay: money(perDay), total: money(total), dueAtCounter: money(atCounter) };
  return {
    name, url, company,
    ...(photo ? { photo: photoOf(photo) } : {}), ...(seats ? { seats } : {}), ...(doors ? { doors } : {}), ...(bags ? { bags } : {}), ...(gearbox ? { gearbox } : {}),
    ...Object.fromEntries(Object.entries(priced).filter(([, price]) => price)),
  };
}

const CLIO = { name: "Renault Clio or similar", photo: "renault-clio-5d-schwarz-2020", seats: 5, total: 16.55, doors: 5, bags: 2, gearbox: "manual" as const };
const PICANTO = { name: "Kia Picanto or similar", photo: "kia-picanto-5d-grey-2024", seats: 4, total: 16.55 };
const FOCUS = { name: "Ford Focus or similar", photo: "ford-focus-5d-blau-2020", seats: 5, total: 18.4 };
const CAPTUR = { name: "Renault Captur or similar", photo: "renault-captur-5d-blau-2020", seats: 5, total: 18.4 };
const QASHQAI = { name: "Nissan Qashqai or similar", photo: "nissan-qashqai-5d-weiss-2022", seats: 5, total: 24.1 };
const XC40 = { name: "Volvo XC40 or similar", photo: "volvo-xc40-suv-4d-silver-2023-JV", seats: 5, total: 30.42 };
const FROM_SIXT: Offer[] = [CLIO, PICANTO, FOCUS, CAPTUR, QASHQAI, XC40];

const EUROPCAR = { company: "Europcar", url: "https://www.europcar.com/en-us/places/car-rental-portugal/lisbon/lisbon-airport" };
const HERTZ = { company: "Hertz", url: "https://www.hertz.com/us/en/location/portugal/lisbon/lisap01" };
const BY_DAY: Offer[] = [
  { ...CLIO, total: undefined, perDay: 38 },
  { ...FOCUS, ...EUROPCAR, total: undefined, perDay: 52, atCounter: 40 },
  { ...QASHQAI, ...HERTZ, name: "Nissan Qashqai 1.3 DIG-T Acenta Premium automatic or similar", total: undefined, perDay: 61 },
  { ...PICANTO, ...EUROPCAR, seats: undefined, total: undefined, perDay: 29 },
  { ...XC40, ...HERTZ, photo: "no-such-car", total: undefined, perDay: 88 },
  { ...CAPTUR, photo: undefined, total: undefined },
];

const TRIP = { place: "Lisbon Airport", pickUp: "2027-01-10T10:00", dropOff: "2027-01-13T10:00" };

const card = (offers: Offer[], readAt = justNow, more: { compact?: true } = {}): CarsCard => ({
  kind: "cars", v: 1, sentAt: readAt, ...TRIP, ...more,
  cars: offers.map((offer, index) => ({ id: String(index), ...offered(offer, readAt) })),
});

const reviews = { name: "openstreetmap.org", url: "https://www.openstreetmap.org/", readAt: justNow };
const COUNTERS: Omit<Counter, "id">[] = [
  { name: "Sixt Lisbon Airport Shuttle", address: "Rua C, Edifício 124, Aeroporto de Lisboa", url: SIXT, phone: "+351 255 788 199", hours: ["Mon to Sun: 7 AM to midnight"], photo: "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/50/Lobby_of_the_Moxy_hotel_in_Lisbon%2C_Portugal.jpg/960px-Lobby_of_the_Moxy_hotel_in_Lisbon%2C_Portugal.jpg", rating: { value: 4.1, count: 2316, source: reviews } },
  { name: "Europcar Lisbon Airport", address: "Aeroporto de Lisboa, Terminal 1, Arrivals", url: EUROPCAR.url, rating: { value: 3.8, source: reviews }, photo: "https://thumb.wikimedia.org/wikipedia/commons/no-such-photo.jpg" },
  { name: "Hertz Lisbon Airport, in the car park opposite the arrivals hall of Terminal 1", address: "Alameda das Comunidades Portuguesas, Aeroporto de Lisboa, 1700-007 Lisboa, Portugal" },
];
const counters = (list: Omit<Counter, "id">[]): CarsCard => ({ kind: "cars", v: 1, sentAt: justNow, ...TRIP, counters: list.map((counter, index) => ({ id: String(index), ...counter })) });

export const cars: CarsCard[] = [
  card([{ ...CLIO, perDay: 5.52 }]),
  card(BY_DAY.slice(1, 3)),
  card(FROM_SIXT),
  card(BY_DAY),
  card([...BY_DAY, ...FROM_SIXT]),
  card(BY_DAY.slice(0, 5), yesterday),
  card([BY_DAY[0]!], justNow, { compact: true }),
  card([BY_DAY[2]!], yesterday, { compact: true }),
  counters(COUNTERS),
  counters(COUNTERS.slice(2)),
];
