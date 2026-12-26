import type { Link, LinkPage, LinksCard } from "../../../../packages/shared/cards/links";

const readAt = Date.UTC(2026, 11, 25, 19, 40);

const drawn = (svg: string): string => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" ${svg}</svg>`)}`;
const scene = (sky: string, hill: string, sun: string): string =>
  drawn(`viewBox="0 0 1200 630"><rect width="1200" height="630" fill="${sky}"/><circle cx="380" cy="170" r="70" fill="${sun}"/><path d="M0 420 260 250 480 400 700 220 1200 470V630H0Z" fill="${hill}"/>`);
const DARK_LOGO = drawn(`viewBox="0 0 512 512"><circle cx="256" cy="210" r="110" fill="none" stroke="#14213d" stroke-width="44"/><rect x="96" y="390" width="320" height="44" rx="22" fill="#14213d"/>`);
const WHITE_LOGO = drawn(`viewBox="0 0 512 512"><path d="M96 400 256 112l160 288Z" fill="#fff"/>`);

interface Sample { url: string; title?: string; picture?: string; logo?: true; note?: string; amount?: number; unread?: true }

function linkOf({ url, title, picture, logo, note, amount, unread }: Sample, index: number): Link {
  const page: LinkPage = { ...(title ? { title } : {}), ...(picture ? { picture: { src: picture, ...(logo ? { logo } : {}) } } : {}) };
  return {
    id: String(index), url,
    ...(note ? { note } : {}),
    ...(amount ? { price: { amount, currency: "USD", source: { name: new URL(url).hostname, url, readAt } } } : {}),
    ...(unread ? {} : { page }),
  };
}

const card = (...samples: Sample[]): LinksCard => ({ kind: "links", v: 1, sentAt: readAt, links: samples.map(linkOf) });

const TRAIN = { url: "https://slowrail.example/night-train", title: "The quiet return of the night train", picture: scene("#e8b37a", "#3d5a80", "#fff3c4") };
const TIDE = { url: "https://saltpaper.example/tide-clock", title: "How a tide clock works", picture: scene("#c77dff", "#386641", "#ffd6ff") };
const KITCHENS = { url: "https://plainhouse.example/kitchens", title: "Six small kitchens that got it right", picture: scene("#e56b6f", "#355070", "#ffe5b4") };
const MAPS = { url: "https://mapdrawer.example/field-guide", title: "A field guide to paper maps", picture: scene("#8ecae6", "#6d2e46", "#cdb4db") };
const KEEPER = { url: "https://lampnotes.example/keeper", title: "Notes from a lighthouse keeper" };
const NETS = { url: "https://netloft.example/mending", title: "Mending nets, a short manual" };
const TIMETABLE = { url: "https://dockrail.example/timetable-of-the-old-harbour-railway-1962?edition=winter", title: "Timetable of the old harbour railway, winter 1962 edition, with the ferry connections and every request stop" };
const HARBOUR = { url: "https://harbourboard.example/", title: "The harbour board's new site", picture: DARK_LOGO, logo: true as const };
const PARCELS = { url: "https://quietpost.example/", title: "A quieter way to ship parcels", picture: WHITE_LOGO, logo: true as const };

const EARTH_TREKKERS = { url: "https://www.earthtrekkers.com/2-days-in-lisbon-itinerary/", title: "2 Days in Lisbon: How to Plan the Perfect Lisbon Itinerary", picture: scene("#f2cc8f", "#bc6c25", "#fefae0") };
const TRAVELER = { url: "https://www.cntraveler.com/destinations/lisbon", title: "Lisbon Travel Guide", picture: scene("#a8dadc", "#457b9d", "#f1faee") };
const LISBOA_CARD = { url: "https://www.lisboacard.org/", title: "The Official Lisbon Card 2026", picture: scene("#f4a261", "#264653", "#e9c46a") };

export const links: LinksCard[] = [
  card(MAPS),
  card(KEEPER),
  card({ url: TIMETABLE.url, unread: true }),
  card({ ...TIMETABLE, picture: TRAIN.picture, amount: 12 }),
  card(TRAIN, TIDE),
  card(
    { ...TIDE, title: "Brass tide clock", note: "Free delivery over $50", amount: 84 },
    { ...KITCHENS, title: "Oak tide clock", note: "Made to order", amount: 129.5 },
    { ...MAPS, title: "Tide clock kit", note: "Build it yourself", amount: 42 },
  ),
  card(
    { ...EARTH_TREKKERS, note: "A two-day route through the centre, with a day trip if you want one." },
    { ...TRAVELER, note: "Where to stay and eat, and what to do, in one guide." },
    { ...LISBOA_CARD, note: "The official tourist pass. Worth it if you ride transit and visit a few museums." },
  ),
  card(TRAIN, TIDE, KITCHENS, MAPS),
  card(TRAIN, KEEPER, { url: NETS.url, unread: true }, { ...TIMETABLE, picture: KITCHENS.picture, amount: 12 }, HARBOUR),
  card(TRAIN, TIDE, KITCHENS, MAPS, KEEPER, NETS, TIMETABLE),
  card(HARBOUR, PARCELS, { ...TIMETABLE, picture: TIDE.picture, amount: 1299 }, KEEPER, { url: NETS.url, unread: true }, { ...KITCHENS, amount: 18.5 }, EARTH_TREKKERS, TRAVELER, LISBOA_CARD),
];
