import { expect, it } from "vite-plus/test";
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
  const show = (fields: unknown) => createAgentCard({ store, bot: { id: "scout", name: "Scout", color: "blue" }, threadId: "t1", input: { tool: "show_cards", kind: "flights", fields } });
  const refusal = async (fields: unknown) => { const answer = await show(fields); return answer.ok ? "" : answer.error; };
  return { lines, show, refusal };
}

const SOURCE = { name: "fly.example", url: "https://fly.example/lis-jfk", read_at: "2026-12-25T19:40:00Z" };
const SEGMENT = { from: "LIS", to: { code: "JFK", name: "John F. Kennedy International Airport" }, depart: "2027-01-10T17:05", arrive: "2027-01-10T20:30", minutes: 505, flight: "TP 209" };
const TIMES = { airline: "Harbor Air", url: "https://fly.example/offer-1", segments: [SEGMENT] };
const PRICED = { ...TIMES, total: { amount: 412, currency: "USD" } };
const TRIP = { from: "Lisbon", to: "New York", date: "2027-01-10", source: SOURCE };

it("refuses flights without prices with a plain message, and posts no card", async () => {
  const { lines, show } = chat();
  expect(await show({ ...TRIP, offers: [TIMES] })).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/^No prices: give the schedule as text with links\. flights takes fields \{from, to, offers/) });
  expect(await show({ ...TRIP, offers: [PRICED, TIMES] })).toMatchObject({ ok: false, error: expect.stringMatching(/^No prices: /) });
  expect(await show({ ...TRIP, offers: [PRICED], returns: [TIMES] })).toMatchObject({ ok: false, error: expect.stringMatching(/^No prices: /) });
  expect(lines).toEqual([]);
});

it("refuses flights priced in more than one currency, on the way out or back", async () => {
  const { lines, refusal } = chat();
  const inEuros = { ...PRICED, total: { amount: 380, currency: "EUR" } };
  expect(await refusal({ ...TRIP, offers: [PRICED, inEuros] })).toMatch(/^total: give every total in one currency/);
  expect(await refusal({ ...TRIP, offers: [PRICED], returns: [inEuros] })).toMatch(/^total: give every total in one currency/);
  expect(lines).toEqual([]);
});

it("posts priced flights as one card", async () => {
  const { lines, show } = chat();
  expect(await show({ ...TRIP, offers: [PRICED, { ...PRICED, total: { amount: 389, currency: "USD" } }], tabs: [{ label: "Best", offers: [1, 2] }, { label: "Cheapest", offers: [2, 1] }] })).toMatchObject({ ok: true });
  expect(lines).toHaveLength(1);
});

it("refuses a price nobody can trace, a tab that points past the list, a return before the way out and two flights shown as the one", async () => {
  const { lines, refusal } = chat();
  expect(await refusal({ ...TRIP, source: undefined, offers: [PRICED] })).toMatch(/^offers\[0\]\.total: needs the source it was read on\./);
  expect(await refusal({ ...TRIP, offers: [PRICED], tabs: [{ label: "Best", offers: [1] }, { label: "Cheapest", offers: [2] }] })).toMatch(/^tabs\[1\]\.offers\[0\]: /);
  expect(await refusal({ ...TRIP, offers: [PRICED], return_date: "2027-01-09" })).toMatch(/^return_date: must not be before date\./);
  expect(await refusal({ ...TRIP, offers: [PRICED, PRICED], single: true })).toMatch(/^single: must be true, with exactly one offer/);
  expect(await refusal({ ...TRIP, offers: [{ ...PRICED, segments: [{ ...SEGMENT, depart: "5 pm" }] }] })).toMatch(/^offers\[0\]\.segments\[0\]\.depart: /);
  expect(lines).toEqual([]);
});
