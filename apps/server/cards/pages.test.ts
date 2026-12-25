import type { LookupAddress } from "node:dns";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { pngWithAlpha } from "../link-preview/image.test.ts";
import type { Answer, PinnedRequest } from "../link-preview/net.ts";
import { createLinkPreviews } from "../link-preview/service.ts";
import { linksMakerFrom, PAGES_WAIT_MS } from "./links.ts";
import { shoppingMakerFrom } from "./shopping.ts";

const dirs: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const recorded = (name: string) => readFileSync(join(import.meta.dirname, "..", "link-preview", "fixtures", name));
const html = (head: string) => Buffer.from(`<!doctype html><html><head>${head}</head><body></body></html>`);

/** The web as these tests know it: the pages given answer, "never" does not answer at all, anything else is a 404. */
function web(pages: Record<string, Partial<Answer> | "never">) {
  const dir = mkdtempSync(join(tmpdir(), "tako-card-pages-"));
  dirs.push(dir);
  const request: PinnedRequest = (url) => {
    const page = pages[url.href];
    if (page === "never") return new Promise(() => {});
    return Promise.resolve(page ? { status: 200, location: null, type: "text/html", body: Buffer.alloc(0), ...page } : { status: 404, location: null, type: "", body: Buffer.alloc(0) });
  };
  const resolve = async (): Promise<LookupAddress[]> => [{ address: "93.184.215.14", family: 4 }];
  const previews = createLinkPreviews({ dir, net: { resolve, request } });
  return () => previews;
}

const GUIDE = "https://guide.example/lisbon";
const BOARD = "https://harbourboard.example/";
const PACK = "https://trailhead.example/p/pack";
const KIT = "https://clocks.example/kit";

describe("a link list", () => {
  it("shows each page under its own title, without the site's name, and says the same in text", async () => {
    const show = linksMakerFrom(web({
      [GUIDE]: { body: html(`<title>Two days in Lisbon | Guide Example</title><meta property="og:site_name" content="Guide Example"><meta property="og:image" content="https://guide.example/tram.png">`) },
      "https://guide.example/tram.png": { type: "image/png", body: pngWithAlpha([232, 179, 122, 255], [61, 90, 128, 255]) },
      [BOARD]: { body: html(`<title>Harbour notices</title><meta property="og:image" content="/mark.png">`) },
      "https://harbourboard.example/mark.png": { type: "image/png", body: pngWithAlpha([0, 0, 0, 0], [20, 33, 61, 255]) },
    }));
    const made = await show({ urls: [GUIDE, { url: BOARD, note: "Closures this week", price: { amount: 4, currency: "eur" }, read_at: "2026-12-25T19:40:00Z" }, "https://gone.example/"] });
    expect(made).toMatchObject({ ok: true, text: `Two days in Lisbon: ${GUIDE}\nHarbour notices, €4.00, Closures this week: ${BOARD}\nhttps://gone.example/` });
    const { links } = (made as Extract<typeof made, { ok: true }>).card;
    expect(links).toEqual([
      { id: "0", url: GUIDE, page: { title: "Two days in Lisbon", picture: { src: expect.stringMatching(/^\/api\/link-preview\/image\/[a-f0-9]{32}$/) } } },
      { id: "1", url: BOARD, note: "Closures this week", price: { amount: 4, currency: "EUR", source: { name: "harbourboard.example", url: BOARD, readAt: Date.UTC(2026, 11, 25, 19, 40) } }, page: { title: "Harbour notices", picture: { src: expect.any(String), logo: true } } },
      { id: "2", url: "https://gone.example/", page: {} },
    ]);
  });

  it("goes out without a page that has not answered in time, leaving it unread", async () => {
    const previews = web({ [GUIDE]: { body: html("<title>Two days in Lisbon</title>") }, "https://slow.example/": "never" });
    await previews().get(GUIDE);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const making = linksMakerFrom(previews)({ urls: [GUIDE, "https://slow.example/"] });
    await vi.advanceTimersByTimeAsync(PAGES_WAIT_MS);
    expect(await making).toMatchObject({ ok: true, card: { links: [{ url: GUIDE, page: { title: "Two days in Lisbon" } }, { id: "1", url: "https://slow.example/" }] } });
    expect((await making as { card: { links: object[] } }).card.links[1]).not.toHaveProperty("page");
  });

  it("names the address that is not an https page, then the fields the kind takes", async () => {
    const show = linksMakerFrom(web({}));
    expect(await show({ urls: [GUIDE, "http://guide.example/"] })).toMatchObject({ ok: false, error: expect.stringMatching(/^urls\[1\]\.url: must be an https address\. links takes fields \{urls\}/) });
    expect(await show({ urls: [{ url: GUIDE, title: "Mine" }] })).toMatchObject({ ok: false, error: expect.stringMatching(/^urls\[0\]: has no field "title"\./) });
    expect(await show({ urls: [] })).toMatchObject({ ok: false, error: expect.stringMatching(/^urls: /) });
  });
});

describe("shopping from product pages", () => {
  const shop = () => shoppingMakerFrom(web({
    [PACK]: { body: recorded("product.html") },
    [KIT]: { body: recorded("product-tags.html") },
    [GUIDE]: { body: html("<title>Two days in Lisbon</title>") },
    "https://lamps.example/lamp": { body: html(`<script type="application/ld+json">{"@type":"Product","name":"Harbour Lamp"}</script>`) },
  }));

  it("reads the name, price, photo, rating and shop from a page given as its address, each fact with the page and the time", async () => {
    const before = Date.now();
    const made = await shop()({ products: [PACK, { url: KIT, note: "Build it yourself" }] });
    expect(made).toMatchObject({ ok: true, text: `Packable Backpack 20L, $59.00 at Trailhead Supply: ${PACK}\nTide Clock Kit, £42.50: ${KIT}` });
    const { products } = (made as Extract<typeof made, { ok: true }>).card;
    const read = { name: "trailhead.example", url: PACK, readAt: expect.any(Number) };
    expect(products).toEqual([
      { id: "0", title: "Packable Backpack 20L", url: PACK, photo: "https://trailhead.example/img/pack.jpg", store: "Trailhead Supply", price: { amount: 59, currency: "USD", source: read }, rating: { value: 4.6, count: 128, source: read } },
      { id: "1", title: "Tide Clock Kit", url: KIT, note: "Build it yourself", price: { amount: 42.5, currency: "GBP", source: { name: "clocks.example", url: KIT, readAt: expect.any(Number) } } },
    ]);
    expect(products[0]!.price!.source.readAt).toBeGreaterThanOrEqual(before);
  });

  it("keeps the price a bot read itself, with the bot's source, and takes only the name and photo from the page", async () => {
    const source = { name: "Price Watch", url: "https://pricewatch.example/pack", read_at: "2026-12-24T08:00:00Z" };
    const made = await shop()({ products: [{ url: PACK, price: { amount: 49, currency: "USD" }, source }] });
    expect(made).toMatchObject({ ok: true, card: { products: [{ title: "Packable Backpack 20L", photo: "https://trailhead.example/img/pack.jpg", price: { amount: 49, source: { name: "Price Watch", readAt: Date.UTC(2026, 11, 24, 8) } } }] } });
    expect((made as { card: { products: object[] } }).card.products[0]).not.toHaveProperty("rating");
  });

  it("shows nothing and names the address whose page gave no product, no price, or no answer", async () => {
    const refused = async (url: string) => (await shop()({ products: [PACK, url] }) as { ok: false; error: string });
    expect(await refused(GUIDE)).toEqual({ ok: false, error: expect.stringMatching(new RegExp(`^products\\[1\\]: ${GUIDE} did not give a product name and price\\. Read the page yourself.* shopping takes fields \\{products`)) });
    expect((await refused("https://lamps.example/lamp")).error).toMatch(/^products\[1\]: https:\/\/lamps\.example\/lamp did not give a price\./);
    expect((await refused("https://gone.example/")).error).toMatch(/^products\[1\]: https:\/\/gone\.example\/ did not give a product name and price\./);
  });

  it("leaves a product the bot described alone, price or not", async () => {
    const made = await shoppingMakerFrom(web({}))({ products: [{ title: "City Pack", url: "https://gone.example/city" }] });
    expect(made).toMatchObject({ ok: true, card: { products: [{ id: "0", title: "City Pack", url: "https://gone.example/city" }] } });
  });
});
