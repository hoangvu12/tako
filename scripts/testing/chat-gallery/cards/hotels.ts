import type { Hotel, HotelsCard } from "../../../../packages/shared/cards/hotels";

const justNow = Date.now() - 5 * 60_000;
const yesterday = Date.now() - 26 * 3_600_000;

const SEARCH = "https://www.google.com/travel/search?q=hotels%20lisbon";
const photoOf = (path: string) => `https://thumb.wikimedia.org/wikipedia/commons/thumb/${path}/960px-${path.slice(5)}`;

interface Listing { name: string; at?: [lat: number, lon: number]; perNight?: number; rating?: number; reviews?: number; photo?: string; place?: string; address?: string; soldOut?: true }

function listed({ name, at, perNight, rating, reviews, photo, place, address, soldOut }: Listing, readAt: number): Omit<Hotel, "id"> {
  const source = { name: "google.com", url: SEARCH, readAt };
  return {
    name, url: `${SEARCH}&hotel=${encodeURIComponent(name)}`,
    ...(photo ? { photo } : {}), ...(at ? { position: { lat: at[0], lon: at[1] } } : {}), ...(place ? { place } : {}), ...(address ? { address } : {}), ...(soldOut ? { soldOut } : {}),
    ...(perNight ? { perNight: { amount: perNight, currency: "USD", source }, total: { amount: perNight, currency: "USD", source } } : {}),
    ...(rating ? { rating: { value: rating, ...(reviews ? { count: reviews } : {}), source } } : {}),
  };
}

const BLUE: Listing = { name: "Blue Liberdade Hotel", at: [38.7212, -9.1497], perNight: 109, rating: 4.8, reviews: 552, photo: photoOf("6/65/Blue_Liberdade_Hotel_%E2%80%94_Lisbon%2C_Portugal_%2854868748695%29.jpg"), address: "Rua Alexandre Herculano 13, 1150-005 Lisboa" };
const DUO: Listing = { name: "DUO Hotel Lisbon", at: [38.7363, -9.1341], perNight: 89, rating: 4.7, reviews: 693, photo: photoOf("0/0a/DUO_Hotel_Lisbon_05.jpg") };
const ALTIS: Listing = { name: "Altis Belém Hotel & Spa", at: [38.6935, -9.2104], perNight: 131, rating: 4.7, reviews: 1312, photo: photoOf("f/f1/Grasses%2C_Altis_Bel%C3%A9m_Hotel%2C_Lisbon%2C_2010.jpg") };
const MOXY: Listing = { name: "Moxy Lisbon City", at: [38.7417, -9.1339], perNight: 101, rating: 4.7, reviews: 1607, photo: photoOf("5/50/Lobby_of_the_Moxy_hotel_in_Lisbon%2C_Portugal.jpg") };
const MYRIAD: Listing = { name: "Myriad by Sana Hotels", at: [38.7748, -9.0918], perNight: 186.5, rating: 4.6, reviews: 1461, photo: photoOf("b/b8/Myriad_Hotel%2C_Torre_Vasco_da_Gama%2C_Passeio_do_Tejo%2C_Lisbon%2C_Portugal_julesvernex2.jpg") };
const LAPA: Listing = { name: "Olissippo Lapa Palace", at: [38.7071, -9.1632], perNight: 412, rating: 4.8, reviews: 1283, photo: photoOf("6/6b/Entrance%2C_Olissippo_Lapa_Palace_Hotel%2C_Lisbon%2C_2010.jpg") };
const CENTRAL: Listing[] = [BLUE, DUO, ALTIS, MOXY];
const TWENTY: Listing[] = [...CENTRAL, MYRIAD, LAPA, ...Array.from({ length: 14 }, (_, index) => ({ ...[DUO, MOXY, BLUE][index % 3]!, name: `${["Baixa", "Chiado", "Alfama"][index % 3]} House ${index + 1}`, perNight: 60 + index * 7, at: index === 13 ? undefined : [38.704 + (index % 5) * 0.011, -9.175 + Math.floor(index / 5) * 0.027 + (index % 2) * 0.012] as [number, number] }))];

const BY_AREA: Listing[] = [
  { ...BLUE, place: "Avenida da Liberdade" },
  { ...ALTIS, place: "Belém", soldOut: true },
  { ...MYRIAD, name: "Myriad by Sana Hotels, in the Vasco da Gama Tower on the river", place: "Parque das Nações, by the Oceanarium and the cable car", photo: "https://thumb.wikimedia.org/wikipedia/commons/no-such-photo.jpg" },
  { ...LAPA, photo: undefined, rating: undefined, place: "Lapa" },
];

const STAY = { place: "Lisbon", checkIn: "2027-01-10", checkOut: "2027-01-11", adults: 2 };

const card = (listings: Listing[], readAt = justNow, more: Partial<HotelsCard> = {}): HotelsCard => ({
  kind: "hotels", v: 1, sentAt: readAt, ...STAY, ...more,
  hotels: listings.map((listing, index) => ({ id: String(index), ...listed(listing, readAt) })),
});

export const hotels: HotelsCard[] = [
  card(TWENTY),
  card([BLUE]),
  card(BY_AREA.slice(0, 1), justNow, { checkOut: "2027-01-13", children: 1, rooms: 2 }),
  card(CENTRAL.slice(0, 2)),
  card(BY_AREA),
  card(CENTRAL, yesterday),
  card([{ ...MOXY, perNight: undefined }, { ...DUO, rating: undefined }, LAPA], justNow, { place: undefined, checkIn: undefined, checkOut: undefined, adults: undefined }),
  card([BLUE], justNow, { compact: true, checkOut: "2027-01-13" }),
  card([DUO], yesterday, { compact: true }),
  card([{ ...ALTIS, soldOut: true }], justNow, { compact: true }),
];
