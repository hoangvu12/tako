import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import recorded from "../fixtures/weather-lisbon.json" with { type: "json" };
import { launchVerificationServer } from "../../../scripts/control-tako.ts";

interface Line { text?: string; cards?: unknown; tool?: { name: string; ok?: boolean; output?: string } }

const HOUR_MS = 3_600_000;
const RECORDED_FROM = Date.UTC(2026, 11, 26, 0);
const LISBON_IN_WINTER = "https://photon.komoot.io/api/?q=Lisbon&limit=5&bbox=-52.5%2C-90%2C52.5%2C90&lang=en";
const LISBON_IN_SUMMER = "https://photon.komoot.io/api/?q=Lisbon&limit=5&bbox=-37.5%2C-90%2C67.5%2C90&lang=en";
const FORECAST = "https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=38.7078&lon=-9.1366";

function forecastFromThisHour(): unknown {
  const later = Math.floor(Date.now() / HOUR_MS) * HOUR_MS - RECORDED_FROM;
  const timeseries = recorded.forecast.properties.timeseries.map((entry) => ({ ...entry, time: new Date(Date.parse(entry.time) + later).toISOString() }));
  return { ...recorded.forecast, properties: { ...recorded.forecast.properties, timeseries } };
}

it("posts the weather of the town the bot named as a card, and refuses a town the place search does not know", async () => {
  const dir = mkdtempSync(join(tmpdir(), "weather-pages-"));
  const pages = join(dir, "pages.json");
  const place = { type: "application/json", body: JSON.stringify(recorded.placeByTownAlone) };
  writeFileSync(pages, JSON.stringify({ [LISBON_IN_WINTER]: place, [LISBON_IN_SUMMER]: place, [FORECAST]: { type: "application/json", body: JSON.stringify(forecastFromThisHour()) } }));
  const calls = [
    { kind: "weather", fields: { place: "Lisbon", time_zone: "Europe/Lisbon" } },
    { kind: "weather", fields: { place: "Lisbonn", time_zone: "Europe/Lisbon" } },
  ];
  const fixture = await launchVerificationServer({ TAKO_TEST_RECORDED_PAGES: pages, FAKE_CLAUDE_MCP_TOOLS: JSON.stringify(calls.map((args) => ({ tool: "show_cards", arguments: args }))) });
  const api = async (method: string, path: string, body?: unknown) =>
    (await fetch(fixture.info.url + path, { method, headers: { origin: fixture.info.url, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json() as Promise<any>;
  try {
    const { bot } = await api("POST", "/api/bots", { name: "Scout" });
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "What is the weather in Lisbon?" });
    const lines = async (): Promise<Line[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    const answered = async () => (await lines()).flatMap(({ tool }) => tool?.name.endsWith("show_cards") && tool.ok !== undefined ? [tool] : []);
    await expect.poll(async () => (await answered()).length, { timeout: 40_000 }).toBe(2);
    const [shown, refused] = await answered();
    expect(shown).toMatchObject({ ok: true });
    expect(refused).toMatchObject({ ok: false, output: expect.stringContaining("was not found where the clock runs on Europe/Lisbon. Name the town with its country and give that town's own time_zone, or answer in text. weather takes fields {place, time_zone") });
    const withCards = (await lines()).filter((line) => line.cards);
    expect(withCards).toMatchObject([{
      text: expect.stringMatching(/^Lisbon, Portugal \(asked for "Lisbon"\): -?\d+°C, [a-z ]+\.\n- Today: [\s\S]*\nData from MET Norway\.$/u),
      cards: { kind: "weather", place: "Lisbon, Portugal", askedFor: "Lisbon", timeZone: "Europe/Lisbon", daysShown: 3, now: { temperature: expect.any(Number), wind: expect.any(Number) }, sun: [] },
    }]);
    expect((withCards[0]!.cards as { days: unknown[] }).days.length).toBeGreaterThanOrEqual(8);
  } finally {
    await fixture.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 90_000);
