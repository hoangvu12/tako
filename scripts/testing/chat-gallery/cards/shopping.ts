import type { Product, ShoppingCard } from "../../../../packages/shared/cards/shopping";

const readAt = Date.UTC(2026, 11, 25, 19, 40);

interface Listing { title: string; store: string; amount: number; url: string; photo?: string; rating?: { value: number; count: number }; was?: number; note?: string; badge?: string }

function sold({ title, store, amount, url, photo, rating, was, note, badge }: Listing): Omit<Product, "id"> {
  const source = { name: new URL(url).hostname.replace(/^www\./, ""), url, readAt };
  return {
    title, store, url,
    ...(photo ? { photo } : {}), ...(note ? { note } : {}), ...(badge ? { badge } : {}),
    price: { amount, currency: "USD", source },
    ...(was ? { oldPrice: { amount: was, currency: "USD", source } } : {}),
    ...(rating ? { rating: { ...rating, source } } : {}),
  };
}

const BATAC = { title: "Batac 16L Daypack - Del Día", store: "Cotopaxi", amount: 70, url: "https://www.cotopaxi.com/products/batac-16l-pack-del-dia", photo: "https://www.cotopaxi.com/cdn/shop/files/1200x1200png-Batac16L_DelDia_F.png?v=1691516385" };
const PACKABLE = { title: "Packable Backpack", store: "Eagle Creek", amount: 59, url: "https://www.eaglecreek.com/products/packable-backpack-20l", photo: "https://eaglecreek.com/cdn/shop/files/EC060401-424_a.jpg?v=1747268159&width=1200", rating: { value: 4.8, count: 6 } };
const ROVER = { title: "Rover Pack Classic", store: "Topo Designs", amount: 99, url: "https://topodesigns.com/products/rover-pack-classic", photo: "https://topodesigns.com/cdn/shop/files/Rover-Pack-Classic.webp?v=1792072971&width=1920" };
const REFRACTION = { title: "18L Packable Backpack", store: "Matador", amount: 75, url: "https://www.matadorequipment.com/products/refraction-packable-backpack", photo: "https://www.matadorequipment.com/cdn/shop/files/MATZPB18001BK_Matador_PackableBackpack_Black_1_2883x.jpg?v=1780074429" };
const CLASSIC = { title: "Classic Backpack", store: "Herschel Supply Co. USA", amount: 44.99, url: "https://www.herschel.com/shop/backpacks/classic-backpack", photo: "https://herschel.com/cdn/shop/files/11544-00001-os-01-E5oVpBxN.jpg?v=1781553840&width=1920", rating: { value: 4.4, count: 282 } };
const CITY = { title: "City Pack 2", store: "Aer", amount: 149, url: "https://www.aersf.com/products/city-pack-2", photo: "https://aersf.com/cdn/shop/files/AER21059_citypack2_black_34hero_1200x.jpg?v=1740163065" };
const PACKS: Listing[] = [BATAC, PACKABLE, ROVER, REFRACTION, CLASSIC, CITY];

const MORE_PACKS: Listing[] = [
  { ...BATAC, title: "Batac 24L Backpack - Del Día", amount: 100, url: "https://www.cotopaxi.com/products/batac-24l-pack-del-dia" },
  { ...PACKABLE, title: "Packable Tote/Sling", amount: 35, url: "https://www.eaglecreek.com/products/packable-tote-sling-bag", rating: undefined },
  { ...ROVER, title: "Rover Pack Mini", amount: 79, url: "https://topodesigns.com/products/rover-pack-mini" },
  { ...REFRACTION, title: "ReFraction Packable Duffle", amount: 80, url: "https://www.matadorequipment.com/products/refraction-packable-duffle", photo: undefined },
  { ...CLASSIC, title: "Classic Backpack XL", amount: 54.99, url: "https://www.herschel.com/shop/backpacks/classic-backpack-xl" },
  { ...CITY, title: "Day Pack 3", amount: 159, url: "https://www.aersf.com/products/day-pack-3" },
];

const card = (listings: Listing[], verdict?: string): ShoppingCard => ({
  kind: "shopping", v: 1, sentAt: readAt, ...(verdict ? { verdict } : {}),
  products: listings.map((listing, index) => ({ id: String(index), ...sold(listing) })),
});

const drawn = (width: number, height: number, inside: string): string =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${inside}</svg>`)}`;
const bottle = (x: number, y: number, fill: string): string =>
  `<rect x="${x + 30}" y="${y}" width="40" height="36" rx="8" fill="${fill}"/><rect x="${x}" y="${y + 30}" width="100" height="230" rx="30" fill="${fill}"/>`;
const ODD_PHOTOS: Listing[] = [
  { title: "Cut-out photo", store: "Eagle Creek", amount: 29, url: "https://www.eaglecreek.com/products/cut-out", photo: drawn(600, 600, bottle(250, 170, "#2f9e6e")) },
  { title: "Dark-ground photo", store: "Aer", amount: 34, url: "https://www.aersf.com/products/dark-ground", photo: drawn(600, 600, `<rect width="600" height="600" fill="#15171c"/>${bottle(250, 170, "#3f7fa3")}`) },
  { title: "Wide 2:1 photo", store: "Cotopaxi", amount: 39, url: "https://www.cotopaxi.com/products/wide", photo: drawn(800, 400, `<rect width="800" height="400" fill="#e6ddd0"/><rect y="290" width="800" height="110" fill="#8a5a3a"/>${bottle(350, 40, "#c46a2b")}`) },
];

const unpriced: ShoppingCard = { kind: "shopping", v: 1, sentAt: readAt, products: [{ id: "0", title: ROVER.title, store: ROVER.store, url: ROVER.url }] };

export const shopping: ShoppingCard[] = [
  card([CLASSIC]),
  card([{ ...CITY, note: "The only one here with a padded sleeve for a 16-inch laptop" }]),
  unpriced,
  card([{ ...PACKABLE, badge: "Lightest" }, { ...CLASSIC, was: 59.99, badge: "25% off" }], "The Packable Backpack folds into its own pocket; the Classic holds more."),
  card([BATAC, CITY]),
  card(PACKS, "The Packable Backpack is the lightest on the wallet of the two with reviews"),
  card([
    { ...PACKABLE, note: "Folds into its own pocket" },
    { ...ROVER, photo: undefined, badge: "Best for rain" },
    { ...CLASSIC, was: 59.99 },
    { ...REFRACTION, title: "ReFraction 18L Packable Backpack in recycled ripstop nylon, black", photo: "https://www.matadorequipment.com/cdn/shop/files/no-such-photo.jpg" },
  ]),
  card([...PACKS.slice(0, 2), { ...ROVER, badge: "Best for rain" }, { ...REFRACTION, photo: undefined }, { ...CLASSIC, was: 59.99, badge: "25% off" }, CITY, ...MORE_PACKS], "Twelve under $160, sorted by how small they pack"),
  card(ODD_PHOTOS),
  { ...card([{ ...ROVER, rating: { value: 4.6, count: 41 } }]), products: [{ ...card([ROVER]).products[0]!, soldOut: true }] },
];
