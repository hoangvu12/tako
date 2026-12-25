import type { Product, ShoppingCard } from "../../../../packages/shared/cards/shopping";

const readAt = Date.UTC(2026, 11, 25, 19, 40);
const sold = (id: string, title: string, store: string, amount: number, url: string, photo?: string, rating?: { value: number; count: number }): Product => {
  const source = { name: new URL(url).hostname.replace(/^www\./, ""), url, readAt };
  return { id, title, store, url, ...(photo ? { photo } : {}), price: { amount, currency: "USD", source }, ...(rating ? { rating: { ...rating, source } } : {}) };
};

const PACKS = [
  sold("0", "Batac 16L Daypack - Del Día", "Cotopaxi", 70, "https://www.cotopaxi.com/products/batac-16l-pack-del-dia", "https://www.cotopaxi.com/cdn/shop/files/1200x1200png-Batac16L_DelDia_F.png?v=1691516385"),
  sold("1", "Packable Backpack", "Eagle Creek", 59, "https://www.eaglecreek.com/products/packable-backpack-20l", "https://eaglecreek.com/cdn/shop/files/EC060401-424_a.jpg?v=1747268159&width=1200", { value: 4.8, count: 6 }),
  sold("2", "Rover Pack Classic", "Topo Designs", 99, "https://topodesigns.com/products/rover-pack-classic", "https://topodesigns.com/cdn/shop/files/Rover-Pack-Classic.webp?v=1792072971&width=1920"),
  sold("3", "18L Packable Backpack", "Matador", 75, "https://www.matadorequipment.com/products/refraction-packable-backpack", "https://www.matadorequipment.com/cdn/shop/files/MATZPB18001BK_Matador_PackableBackpack_Black_1_2883x.jpg?v=1780074429"),
  sold("4", "Classic Backpack", "Herschel Supply Co. USA", 44.99, "https://www.herschel.com/shop/backpacks/classic-backpack", "https://herschel.com/cdn/shop/files/11544-00001-os-01-E5oVpBxN.jpg?v=1781553840&width=1920", { value: 4.4, count: 282 }),
  sold("5", "City Pack 2", "Aer", 149, "https://www.aersf.com/products/city-pack-2", "https://aersf.com/cdn/shop/files/AER21059_citypack2_black_34hero_1200x.jpg?v=1740163065"),
];

const card = (products: Product[], verdict?: string): ShoppingCard => ({ kind: "shopping", v: 1, sentAt: readAt, ...(verdict ? { verdict } : {}), products });
const { photo: _, price: __, ...bare } = PACKS[2]!;

export const shopping: ShoppingCard[] = [
  card(PACKS, "The Packable Backpack is the lightest on the wallet of the two with reviews"),
  card([PACKS[4]!]),
  card([PACKS[1]!, bare]),
];
