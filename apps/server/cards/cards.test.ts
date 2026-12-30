import { describe, expect, it } from "vite-plus/test";
import { createAgentCard, type AgentCardStore } from "../agent-cards.ts";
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
  const show = (kind: unknown, fields?: unknown, beside = {}) =>
    createAgentCard({ store, bot: { id: "scout", name: "Scout", color: "blue" }, threadId: "t1", input: { tool: "show_cards", kind, ...(fields === undefined ? {} : { fields }), ...beside } });
  return { lines, show };
}

const PACK = { title: "Packable Backpack", url: "https://shop.example/pack", store: "Eagle Creek" };
const SOURCE = { name: "shop.example", url: "https://shop.example/pack", read_at: "2026-12-25T19:40:00Z" };
const KINDS = ["links", "x", "shopping", "places", "hotels", "flights", "cars", "weather", "events"];

describe("show_cards", () => {
  it("answers a call with only a kind by saying what that kind takes, and posts nothing", async () => {
    const { lines, show } = chat();
    for (const kind of KINDS) {
      expect(await show(kind), kind).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(new RegExp(`${kind} takes fields \\{`)) });
    }
    expect(await show("shopping")).toMatchObject({ error: expect.stringMatching(/^shopping takes fields \{products/) });
    expect(lines).toEqual([]);
  });

  it("answers what stands beside kind and fields with the fields the kind takes", async () => {
    const { lines, show } = chat();
    expect(await show("shopping", { products: [PACK] }, { verdikt: "The lightest" })).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/^"verdikt" does not belong beside kind and fields\. .*shopping takes fields \{products/) });
    expect(await show("shopping", undefined, { products: [PACK] })).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/^"products" does not belong/) });
    expect(lines).toEqual([]);
  });

  it("names a wrong or missing field, then the fields the kind takes", async () => {
    const { lines, show } = chat();
    const refused = async (fields: unknown) => (await show("shopping", fields) as { error: string }).error;
    expect(await refused({ products: [{ url: PACK.url }] })).toMatch(/^products\[0\]\.title: is required\. shopping takes fields \{products/);
    expect(await refused({ products: [{ ...PACK, sold_out: "true" }] })).toMatch(/^products\[0\]\.sold_out: must be true or false\./);
    expect(await refused({ items: [PACK] })).toMatch(/^fields: has no field "items"\. shopping takes fields/);
    expect(await refused({ products: [{ ...PACK, url: "http://shop.example/pack" }] })).toMatch(/^products\[0\]\.url: must be an https address\./);
    expect(await refused({ products: [{ ...PACK, photo: "http://shop.example/pack.jpg" }] })).toMatch(/^products\[0\]\.photo: must be an https address\./);
    expect(await refused({ products: [] })).toMatch(/^products: /);
    expect(await refused({ products: [{ ...PACK, rating: { value: 4.8, count: 1.5 }, source: SOURCE }] })).toMatch(/^products\[0\]\.rating\.count: must be a whole number/);
    expect(await refused({ source: { name: "shop.example" }, products: [{ ...PACK, source: SOURCE }] })).toMatch(/^source\.url: is required\./);
    for (const read_at of ["2026", "2026-12-25", {}]) {
      expect(await refused({ products: [{ ...PACK, source: { ...SOURCE, read_at } }] })).toMatch(/^products\[0\]\.source\.read_at: must be a full date and time/);
    }
    expect(lines).toEqual([]);
  });

  it("refuses a kind that does not exist, naming the ones that do", async () => {
    const { lines, show } = chat();
    expect(await show("recipes", {})).toEqual({ ok: false, status: 400, error: `kind: must be one of ${KINDS.join(", ")}.` });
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

  it("cuts a title that is too long between whole characters", async () => {
    const { lines, show } = chat();
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    await show("shopping", { products: [{ ...PACK, title: `${"a".repeat(195)}${family}${family}` }] });
    expect(lines[0]!.cards).toMatchObject({ products: [{ title: "a".repeat(195) }] });
  });

  it("refuses a price without the page it was read on", async () => {
    const { lines, show } = chat();
    expect(await show("shopping", { products: [{ ...PACK, price: { amount: 59, currency: "USD" } }] }))
      .toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/^products\[0\]\.price: needs the source it was read on\./) });
    expect(lines).toEqual([]);
  });
});
