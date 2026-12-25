import { describe, expect, it } from "vite-plus/test";
import { CARD_KINDS } from "../../../packages/shared/cards/card.ts";
import { createAgentCard, type AgentCardStore } from "../chat-widgets.ts";
import type { Message } from "../store.ts";

function chat() {
  const lines: Message[] = [];
  const store: AgentCardStore = {
    messagesFor: () => lines,
    appendMessage: (_, message) => {
      const line: Message = { ...message, id: `m${lines.length + 1}`, at: 1 };
      lines.push(line);
      return line;
    },
    patchMessage: () => null,
  };
  const show = (kind: unknown, fields?: unknown) =>
    createAgentCard({ store, bot: { id: "scout", name: "Scout", color: "blue" }, threadId: "t1", input: { tool: "show_cards", kind, fields } });
  return { lines, show };
}

const PACK = { title: "Packable Backpack", url: "https://shop.example/pack", store: "Eagle Creek" };
const SOURCE = { name: "shop.example", url: "https://shop.example/pack", read_at: "2026-12-25T19:40:00Z" };

describe("show_cards", () => {
  it("answers a call with only a kind by saying what that kind takes, or that it is not available yet, and posts nothing", async () => {
    const { lines, show } = chat();
    for (const kind of CARD_KINDS) {
      expect(await show(kind), kind).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(new RegExp(`${kind} (takes fields \\{|kind is not available yet)`)) });
    }
    expect(lines).toEqual([]);
  });

  it("names a wrong or missing field, then the fields the kind takes", async () => {
    const { lines, show } = chat();
    const refused = async (fields: unknown) => (await show("shopping", fields) as { error: string }).error;
    expect(await refused({ products: [{ url: PACK.url }] })).toMatch(/^products\[0\]\.title: is required\. shopping takes fields \{products/);
    expect(await refused({ items: [PACK] })).toMatch(/^fields: has no field "items"\. shopping takes fields/);
    expect(await refused({ products: [{ ...PACK, url: "http://shop.example/pack" }] })).toMatch(/^products\[0\]\.url: must be an https address\./);
    expect(await refused({ products: [{ ...PACK, photo: "http://shop.example/pack.jpg" }] })).toMatch(/^products\[0\]\.photo: must be an https address\./);
    expect(await refused({ products: [] })).toMatch(/^products: /);
    expect(lines).toEqual([]);
  });

  it("refuses a kind that does not exist, naming the ones that do", async () => {
    const { lines, show } = chat();
    expect(await show("recipes", {})).toEqual({ ok: false, status: 400, error: `kind: must be one of ${CARD_KINDS.join(", ")}.` });
    expect(lines).toEqual([]);
  });

  it("posts products as one line whose text lists them", async () => {
    const { lines, show } = chat();
    const fields = { products: [{ ...PACK, price: { amount: 59, currency: "usd" }, rating: { value: 4.8, count: 6 }, source: SOURCE }, { title: "City Pack", url: "https://shop.example/city" }] };
    expect(await show("shopping", fields)).toEqual({ ok: true, messageId: "m1" });
    expect(lines[0]).toMatchObject({ role: "bot", text: "Packable Backpack, $59.00 at Eagle Creek: https://shop.example/pack\nCity Pack: https://shop.example/city" });
    const source = { name: "shop.example", url: "https://shop.example/pack", readAt: Date.UTC(2026, 11, 25, 19, 40) };
    expect(lines[0]!.cards).toMatchObject({ kind: "shopping", products: [
      { ...PACK, price: { amount: 59, currency: "USD", source }, rating: { value: 4.8, count: 6, source } },
      { title: "City Pack", url: "https://shop.example/city" },
    ] });
  });

  it("refuses a price without the page it was read on", async () => {
    const { lines, show } = chat();
    expect(await show("shopping", { products: [{ ...PACK, price: { amount: 59, currency: "USD" } }] }))
      .toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/^products\[0\]\.price: needs the source it was read on\./) });
    expect(lines).toEqual([]);
  });
});
