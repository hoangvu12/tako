import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer } from "../../../scripts/control-tako.ts";

interface Line { text?: string; cards?: unknown; tool?: { name: string; ok?: boolean; output?: string } }

it("fills a link list and product cards from the pages a bot names, and tells the bot which page gave no product", async () => {
  const guide = "https://guide.example/lisbon";
  const pack = "https://trailhead.example/p/pack";
  const folder = mkdtempSync(join(tmpdir(), "tako-recorded-pages-"));
  const pages = join(folder, "pages.json");
  writeFileSync(pages, JSON.stringify({
    [guide]: { body: `<!doctype html><html><head><title>Two days in Lisbon | Guide Example</title><meta property="og:site_name" content="Guide Example"></head></html>` },
    [pack]: { body: readFileSync(join(import.meta.dirname, "..", "link-preview", "fixtures", "product.html"), "utf8") },
  }));
  const calls = [
    { kind: "links", fields: { urls: [guide, { url: "https://gone.example/", note: "Was good last year" }] } },
    { kind: "shopping", fields: { products: [pack, guide] } },
    { kind: "shopping", fields: { products: [pack] } },
  ];
  const fixture = await launchVerificationServer({ TAKO_TEST_RECORDED_PAGES: pages, FAKE_CLAUDE_MCP_TOOLS: JSON.stringify(calls.map((args) => ({ tool: "show_cards", arguments: args }))) });
  const api = async (method: string, path: string, body?: unknown) =>
    (await fetch(fixture.info.url + path, { method, headers: { origin: fixture.info.url, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json() as Promise<any>;
  try {
    const { bot } = await api("POST", "/api/bots", { name: "Scout" });
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "What did you read?" });
    const lines = async (): Promise<Line[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    const answers = async () => (await lines()).flatMap(({ tool }) => tool?.name.endsWith("show_cards") && tool.ok !== undefined ? [tool] : []);
    await expect.poll(async () => (await answers()).length, { timeout: 40_000 }).toBe(3);
    const [listed, refused, sold] = await answers();
    expect(listed).toMatchObject({ ok: true });
    expect(refused).toMatchObject({ ok: false, output: expect.stringContaining(`products[1]: ${guide} did not give a product name and price.`) });
    expect(sold).toMatchObject({ ok: true });
    const cards = (await lines()).filter((line) => line.cards);
    expect(cards).toMatchObject([
      { text: `Two days in Lisbon: ${guide}\nWas good last year: https://gone.example/`, cards: { kind: "links", links: [{ url: guide, page: { title: "Two days in Lisbon" } }, { url: "https://gone.example/", note: "Was good last year", page: {} }] } },
      { text: `Packable Backpack 20L, $59.00 at Trailhead Supply: ${pack}`, cards: { kind: "shopping", products: [{ title: "Packable Backpack 20L", photo: "https://trailhead.example/img/pack.jpg", price: { amount: 59, currency: "USD", source: { name: "trailhead.example", url: pack } }, rating: { value: 4.6, count: 128 } }] } },
    ]);
  } finally {
    await fixture.close();
    rmSync(folder, { recursive: true, force: true });
  }
}, 90_000);
