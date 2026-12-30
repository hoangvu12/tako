import { CardRefusal, type CardBase, type CardShape, type Money, type Rating, type Source, type Sourced } from "./card.ts";
import { isGiven, moneyText, needed, withoutUndefined, readFields, readHttps, readList, readMoney, readRating, readSource, readText, SOURCE_FIELDS, withSource } from "./read.ts";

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
  soldOut?: true;
}

export interface ShoppingCard extends CardBase<"shopping"> {
  /** One line on how the products compare. */
  verdict?: string;
  products: Product[];
}

const MAX_PRODUCTS = 20;

function readProduct(value: unknown, index: number, cardSource: Source | undefined, now: number): Product {
  const at = `products[${index}]`;
  const fields = readFields(value, ["title", "url", "photo", "store", "note", "badge", "price", "old_price", "rating", "sold_out", "source"], at);
  const source = readSource(fields.source, `${at}.source`, now) ?? cardSource;
  if (isGiven(fields.sold_out) && typeof fields.sold_out !== "boolean") throw new CardRefusal(`${at}.sold_out: must be true or false.`);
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
    soldOut: fields.sold_out === true ? true as const : undefined,
  });
}

export const shopping: CardShape<ShoppingCard> = {
  fieldsHelp: `shopping takes fields {products, verdict?, source?}. products: 1 to ${MAX_PRODUCTS}, each the https address of a product's page alone (its name, price, photo and rating are then read from that page), or {title, url, photo?, store?, note?, badge?, price?, old_price?, rating?, sold_out?, source?} for a page you read yourself. price and old_price: {amount, currency}, like {"amount": 59, "currency": "USD"}. rating: {value, count?}, value out of 5. source: the page the price and rating were read on, ${SOURCE_FIELDS}; on the card it counts for every product without its own. sold_out: true when the page says it cannot be bought now. badge: a few words shown on the photo, like "20% off", 40 characters at most. url and photo: https, from the page itself.`,
  parse(value, now) {
    const fields = readFields(value, ["products", "verdict", "source"], "fields");
    const source = readSource(fields.source, "source", now);
    return withoutUndefined({
      kind: "shopping" as const, v: 1 as const, sentAt: now,
      verdict: readText(fields.verdict, "verdict", 200),
      products: readList(fields.products, "products", MAX_PRODUCTS).map((product, index) => readProduct(product, index, source, now)),
    });
  },
  text({ verdict, products }) {
    const lines = products.map(({ title, url, price, store, soldOut }) => `${title}${price ? `, ${moneyText(price, "en")}` : ""}${soldOut ? ", sold out" : ""}${store ? ` at ${store}` : ""}: ${url}`);
    return [...(verdict ? [verdict] : []), ...lines].join("\n");
  },
};
