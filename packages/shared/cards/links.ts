import type { LinkPreview } from "../link-preview.ts";
import { isRecord } from "../json.ts";
import type { CardBase, CardShape, Money, Sourced } from "./card.ts";
import { moneyText, needed, readFields, readHttps, readList, readMoney, readSource, readText, withoutUndefined, withSource } from "./read.ts";

/** What a page says about itself. Empty when it said nothing or could not be read. */
export interface LinkPage {
  title?: string;
  /** `src` is served by this app's server (`/api/link-preview/image/<id>`). A logo is shown whole, a photo fills its box. */
  picture?: { src: string; logo?: true };
}

export interface Link {
  id: string;
  url: string;
  note?: string;
  price?: Sourced<Money>;
  /** Absent while nobody has read the page yet. */
  page?: LinkPage;
}

export interface LinksCard extends CardBase<"links"> {
  links: Link[];
}

const MAX_LINKS = 20;

export const siteOf = (url: string): string => new URL(url).hostname.replace(/^www\./, "");

export function pageOf({ title, image }: LinkPreview): LinkPage {
  return { ...(title ? { title } : {}), ...(image ? { picture: { src: image.src, ...(image.logo ? { logo: true as const } : {}) } } : {}) };
}

function readLink(value: unknown, index: number, now: number): Link {
  const at = `urls[${index}]`;
  const fields = readFields(isRecord(value) ? value : { url: value }, ["url", "note", "price", "read_at"], at);
  const url = needed(readHttps(fields.url, `${at}.url`), `${at}.url`);
  const price = readMoney(fields.price, `${at}.price`);
  return withoutUndefined({
    id: String(index),
    url,
    note: readText(fields.note, `${at}.note`, 160),
    price: withSource(price, price && readSource({ name: siteOf(url), url, read_at: fields.read_at }, at, now), `${at}.price`),
  });
}

export const links: CardShape<LinksCard> = {
  fieldsHelp: `links takes fields {urls}. urls: 1 to ${MAX_LINKS} pages, each an https address, or {url, note?, price?, read_at?} to say more. The title, picture and site name are read from the page. note: a line on why this page, 160 characters at most. price: what the page asks, {amount, currency}, like {"amount": 59, "currency": "USD"}. read_at: when you read that price, if not just now, like "2026-12-25T19:40:00Z".`,
  parse(value, now) {
    const fields = readFields(value, ["urls"], "fields");
    return { kind: "links", v: 1, sentAt: now, links: readList(fields.urls, "urls", MAX_LINKS).map((link, index) => readLink(link, index, now)) };
  },
  text({ links }) {
    return links.map(({ url, note, price, page }) => {
      const said = [page?.title, price && moneyText(price, "en"), note].filter(Boolean).join(", ");
      return said ? `${said}: ${url}` : url;
    }).join("\n");
  },
};
