import { isRecord } from "../../../packages/shared/json.ts";
import { siteOf } from "../../../packages/shared/cards/card.ts";
import { shopping, type ShoppingCard } from "../../../packages/shared/cards/shopping.ts";
import type { LinkPreviews } from "../link-preview/service.ts";
import { linkPreviews } from "../routes/link-preview.ts";
import { cardGivenByBot, type CardMaker } from "./maker.ts";

const PAGE_WAIT_MS = 8_000;

class PageWithoutProduct extends Error {}

async function readFromPage(url: string, index: number, previews: LinkPreviews): Promise<unknown> {
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  const page = await Promise.race([previews.read(url), new Promise<null>((resolve) => { giveUp = setTimeout(resolve, PAGE_WAIT_MS, null); })]);
  clearTimeout(giveUp);
  const preview = page?.preview;
  const read = preview?.product;
  if (!page || !preview || !read?.name || !read.price) {
    throw new PageWithoutProduct(`products[${index}]: ${url} did not give ${read?.name ? "a price" : "a product name and price"}. Read the page yourself and give its title, price and source, or leave it out.`);
  }
  return {
    title: read.name,
    url,
    ...(read.photo ? { photo: read.photo } : {}),
    ...(preview.siteName ? { store: preview.siteName } : {}),
    price: read.price,
    ...(read.rating ? { rating: { value: read.rating.value, ...(read.rating.count === null ? {} : { count: read.rating.count }) } } : {}),
    ...(read.soldOut ? { sold_out: true } : {}),
    source: { name: siteOf(url), url, read_at: new Date(page.readAt).toISOString() },
  };
}

export function shoppingMakerFrom(previews: () => LinkPreviews): CardMaker<ShoppingCard> {
  const given = cardGivenByBot(shopping);
  return async (fields) => {
    if (!isRecord(fields) || !Array.isArray(fields.products)) return given(fields);
    try {
      return await given({ ...fields, products: await Promise.all(fields.products.map((product, index) => (typeof product === "string" ? readFromPage(product, index, previews()) : product))) });
    } catch (error) {
      if (!(error instanceof PageWithoutProduct)) throw error;
      return { ok: false, error: `${error.message} ${shopping.fieldsHelp}` };
    }
  };
}

export const shoppingMaker = shoppingMakerFrom(linkPreviews);
