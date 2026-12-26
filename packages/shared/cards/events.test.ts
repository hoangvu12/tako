import { describe, expect, it } from "vite-plus/test";
import { CardRefusal } from "./card.ts";
import { events } from "./events.ts";

const NOW = Date.UTC(2026, 11, 26, 0, 40);
const PAGE = "https://www.agendalx.pt/events/event/luca-argel-e-jhon-douglas/";
const SOURCE = { name: "Agenda Cultural de Lisboa", url: PAGE };
const CONCERT = { name: "Luca Argel e Jhon Douglas", url: PAGE, category: "music", date: "2026-12-26", time: "21:30", venue: "Casa Capitão", photo: "https://www.agendalx.pt/content/uploads/2026/12/jhon-douglas-e-luca-argel.png" };

const refusal = (fields: unknown): string => {
  try {
    events.parse(fields, NOW);
  } catch (error) {
    if (error instanceof CardRefusal) return error.message;
    throw error;
  }
  return "";
};

describe("an events card", () => {
  it("keeps what the bot read, and marks a price with the page and time it was read", () => {
    const card = events.parse({ source: SOURCE, events: [{ ...CONCERT, price: { amount: 16.5, currency: "eur" } }, { name: "Viva 2007!", url: "https://www.agendalx.pt/events/event/viva-2007/" }] }, NOW);
    expect(card).toEqual({ kind: "events", v: 1, sentAt: NOW, events: [
      { id: "0", ...CONCERT, price: { amount: 16.5, currency: "EUR", source: { ...SOURCE, readAt: NOW } } },
      { id: "1", name: "Viva 2007!", url: "https://www.agendalx.pt/events/event/viva-2007/" },
    ] });
  });

  it("writes the chat's text with when, where, the price and the page", () => {
    const card = events.parse({ source: SOURCE, events: [
      { ...CONCERT, price: { amount: 16.5, currency: "EUR" } },
      { name: "Viva 2007!", url: "https://www.agendalx.pt/events/event/viva-2007/", date: "2026-12-31", price: { amount: 0, currency: "EUR" } },
      { name: "Júlio Pomar: Equus", url: "https://www.agendalx.pt/events/event/julio-pomar-equus/", date: "2026-09-18", end_date: "2026-12-27", venue: "Panteão Nacional" },
    ] }, NOW);
    expect(events.text(card).split("\n")).toEqual([
      `- Luca Argel e Jhon Douglas, 2026-12-26 21:30, Casa Capitão, €16.50: ${PAGE}`,
      "- Viva 2007!, 2026-12-31, free: https://www.agendalx.pt/events/event/viva-2007/",
      "- Júlio Pomar: Equus, 2026-09-18 to 2026-12-27, Panteão Nacional: https://www.agendalx.pt/events/event/julio-pomar-equus/",
    ]);
  });

  it("refuses a price nobody says where it was read", () => {
    expect(refusal({ events: [{ ...CONCERT, price: { amount: 16.5, currency: "EUR" } }] })).toMatch(/^events\[0\]\.price: needs the source it was read on\./);
  });

  it("names the field that is wrong", () => {
    expect(refusal({ events: [] })).toMatch(/^events: /);
    expect(refusal({ events: Array.from({ length: 9 }, () => CONCERT) })).toMatch(/^events: at most 8/);
    expect(refusal({ events: [{ ...CONCERT, url: undefined }] })).toMatch(/^events\[0\]\.url: is required\./);
    expect(refusal({ events: [{ ...CONCERT, category: "concert" }] })).toMatch(/^events\[0\]\.category: must be one of film, music, sports, stage, other\./);
    expect(refusal({ events: [{ ...CONCERT, date: "26 Dec" }] })).toMatch(/^events\[0\]\.date: must be a date like/);
    expect(refusal({ events: [{ ...CONCERT, time: "9:30 PM" }] })).toMatch(/^events\[0\]\.time: must be a 24-hour time/);
    expect(refusal({ events: [{ ...CONCERT, date: undefined }] })).toMatch(/^events\[0\]: end_date and time need a date\./);
    expect(refusal({ events: [{ ...CONCERT, end_date: "2026-12-25" }] })).toMatch(/^events\[0\]\.end_date: must not be before date\./);
    expect(refusal({ events: [{ ...CONCERT, ticket_code: "A1" }] })).toMatch(/^events\[0\]: has no field "ticket_code"\./);
  });
});
