import { isRecord } from "../../../packages/shared/json.ts";
import { siteOf } from "../../../packages/shared/cards/links.ts";
import { shopping, type ShoppingCard } from "../../../packages/shared/cards/shopping.ts";
import type { LinkPreviews } from "../link-preview/service.ts";
import { linkPreviews } from "../routes/link-preview.ts";
import { cardGivenByBot, type CardMaker } from "./maker.ts";

const PAGE_WAIT_MS = 8_000;

class PageWithoutProduct extends Error {}

/** A product given as its page's address alone, or without a title, is read from what the shop's page publishes. */
async function readFromPage(given: unknown, index: number, previews: LinkPreviews): Promise<unknown> {
  const product = isRecord(given) ? given : { url: given };
  if (typeof product.url !== "string" || product.title !== undefined) return given;
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  const preview = await Promise.race([previews.get(product.url), new Promise<null>((resolve) => { giveUp = setTimeout(resolve, PAGE_WAIT_MS, null); })]);
  clearTimeout(giveUp);
  const read = preview?.product;
  const price = product.price ?? read?.price;
  if (!preview || !read?.name || !price) {
    throw new PageWithoutProduct(`products[${index}]: ${product.url} did not give ${read?.name ? "a price" : "a product name and price"}. Read the page yourself and give its title, price and source, or leave it out.`);
  }
  const ownFacts = product.price !== undefined || product.rating !== undefined || product.source !== undefined;
  return {
    title: read.name,
    ...(read.photo ? { photo: read.photo } : {}),
    ...(preview.siteName ? { store: preview.siteName } : {}),
    ...(ownFacts ? {} : {
      price,
      ...(read.rating ? { rating: { value: read.rating.value, ...(read.rating.count === null ? {} : { count: read.rating.count }) } } : {}),
      source: { name: siteOf(product.url), url: product.url, read_at: new Date().toISOString() },
    }),
    ...product,
  };
}

export function shoppingMakerFrom(previews: () => LinkPreviews): CardMaker<ShoppingCard> {
  const given = cardGivenByBot(shopping);
  return async (fields) => {
    if (!isRecord(fields) || !Array.isArray(fields.products)) return given(fields);
    try {
      return await given({ ...fields, products: await Promise.all(fields.products.map((product, index) => readFromPage(product, index, previews()))) });
    } catch (error) {
      if (!(error instanceof PageWithoutProduct)) throw error;
      return { ok: false, error: `${error.message} ${shopping.fieldsHelp}` };
    }
  };
}

export const shoppingMaker = shoppingMakerFrom(linkPreviews);
