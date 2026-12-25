import { CardRefusal, type CardBase, type CardShape, type Money, type Rating, type Sourced } from "./card.ts";
import { moneyText, needed, withoutUndefined, readFields, readHttps, readList, readMoney, readRating, readSource, readText, SOURCE_FIELDS, withSource } from "./read.ts";

export interface Product {
  /** Names the product within its card, for the detail tab. */
  id: string;
  title: string;
  url: string;
  photo?: string;
  store?: string;
  note?: string;
  badge?: string;
  price?: Sourced<Money>;
  /** Higher than `price` and in its currency. */
  oldPrice?: Sourced<Money>;
  rating?: Sourced<Rating>;
}

export interface ShoppingCard extends CardBase<"shopping"> {
  /** One line on how the products compare. */
  verdict?: string;
  products: Product[];
}

const MAX_PRODUCTS = 20;

function readProduct(value: unknown, index: number, cardSource: unknown, now: number): Product {
  const at = `products[${index}]`;
  const fields = readFields(value, ["title", "url", "photo", "store", "note", "badge", "price", "old_price", "rating", "source"], at);
  const source = readSource(fields.source ?? cardSource, `${at}.source`, now);
  const price = readMoney(fields.price, `${at}.price`);
  const oldPrice = readMoney(fields.old_price, `${at}.old_price`);
  if (oldPrice && (oldPrice.currency !== price?.currency || oldPrice.amount <= price.amount)) {
    throw new CardRefusal(`${at}.old_price: must be higher than price and in the same currency.`);
  }
  return withoutUndefined({
    id: String(index),
    title: needed(readText(fields.title, `${at}.title`, 200), `${at}.title`),
    url: needed(readHttps(fields.url, `${at}.url`), `${at}.url`),
    photo: readHttps(fields.photo, `${at}.photo`),
    store: readText(fields.store, `${at}.store`, 80),
    note: readText(fields.note, `${at}.note`, 160),
    badge: readText(fields.badge, `${at}.badge`, 40),
    price: withSource(price, source, `${at}.price`),
    oldPrice: withSource(oldPrice, source, `${at}.old_price`),
    rating: withSource(readRating(fields.rating, `${at}.rating`), source, `${at}.rating`),
  });
}

export const shopping: CardShape<ShoppingCard> = {
  fieldsHelp: `shopping takes fields {products, verdict?, source?}. products: 1 to ${MAX_PRODUCTS} of {title, url, photo?, store?, note?, badge?, price?, old_price?, rating?, source?}. price and old_price: {amount, currency}, like {"amount": 59, "currency": "USD"}. rating: {value, count?}, value out of 5. source: ${SOURCE_FIELDS}, the page the price and rating were read on; on the card it counts for every product without its own; read_at (ISO) only when you read it earlier. badge: a few words shown on the photo, like "20% off", 40 characters at most. url and photo: https, from the page itself.`,
  parse(value, now) {
    const fields = readFields(value, ["products", "verdict", "source"], "fields");
    return withoutUndefined({
      kind: "shopping" as const, v: 1 as const, sentAt: now,
      verdict: readText(fields.verdict, "verdict", 200),
      products: readList(fields.products, "products", MAX_PRODUCTS).map((product, index) => readProduct(product, index, fields.source, now)),
    });
  },
  text({ verdict, products }) {
    const lines = products.map(({ title, url, price, store }) => `${title}${price ? `, ${moneyText(price, "en")}` : ""}${store ? ` at ${store}` : ""}: ${url}`);
    return [...(verdict ? [verdict] : []), ...lines].join("\n");
  },
};
