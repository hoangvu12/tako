import { expect, it } from "vite-plus/test";
import { launchVerificationServer } from "../../../scripts/control-tako.ts";

interface Line { text?: string; cards?: unknown; tool?: { name: string; ok?: boolean; output?: string } }

it("posts the card a bot shows, and answers a wrong call with the fields the kind takes", async () => {
  const url = "https://shop.example/pack";
  const fields = { source: { name: "shop.example", url }, products: [{ title: "Packable Backpack", url, price: { amount: 59, currency: "USD" } }] };
  const calls = [{ kind: "shopping" }, { kind: "shopping", ...fields }, { kind: "shopping", fields }];
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MCP_TOOLS: JSON.stringify(calls.map((args) => ({ tool: "show_cards", arguments: args }))) });
  const api = async (method: string, path: string, body?: unknown) =>
    (await fetch(fixture.info.url + path, { method, headers: { origin: fixture.info.url, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json() as Promise<any>;
  try {
    const { bot } = await api("POST", "/api/bots", { name: "Scout" });
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "Find me a pack." });
    const lines = async (): Promise<Line[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    const answers = async () => (await lines()).flatMap(({ tool }) => tool?.name.endsWith("show_cards") && tool.ok !== undefined ? [tool] : []);
    await expect.poll(async () => (await answers()).length, { timeout: 40_000 }).toBe(3);
    const [asked, misplaced, shown] = await answers();
    expect(asked).toMatchObject({ ok: false, output: expect.stringContaining("shopping takes fields {products") });
    expect(misplaced).toMatchObject({ ok: false, output: expect.stringContaining("What the kind takes goes inside fields.") });
    expect(shown).toMatchObject({ ok: true });
    const cards = (await lines()).filter((line) => line.cards);
    expect(cards).toMatchObject([{ text: `Packable Backpack, $59.00: ${url}`, cards: { kind: "shopping", products: [{ title: "Packable Backpack", url, price: { amount: 59, currency: "USD", source: { url } } }] } }]);
  } finally {
    await fixture.close();
  }
}, 90_000);
