import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { parseCommitments } from "./host/commitments.ts";
import { parsePrefs } from "./host/proactive-prefs.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;

const send = (method: string, path: string, body?: unknown) =>
  fetch(`${fixture.info.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
async function made(name: string): Promise<string> {
  const { bot } = await (await send("POST", "/api/bots", { name })).json() as { bot: { id: string } };
  return bot.id;
}
const memoryFile = (botId: string, topic: string) => join(fixture.info.dataDir, "workspaces", botId, "memory", topic);
function remembers(botId: string, topic: string, text: string): void {
  mkdirSync(join(fixture.info.dataDir, "workspaces", botId, "memory"), { recursive: true });
  writeFileSync(memoryFile(botId, topic), text);
}
const promises = (botId: string) => parseCommitments(readFileSync(memoryFile(botId, "commitments.md"), "utf8"));
const wishes = (botId: string) => parsePrefs(readFileSync(memoryFile(botId, "proactive.md"), "utf8"));
const chosen = async () => (await (await send("GET", "/api/config")).json() as { mainBotId: string | null }).mainBotId;

beforeAll(async () => { fixture = await launchVerificationServer({ ...process.env }); }, 60_000);
afterAll(async () => { await fixture?.close(); });

it("makes the chosen bot the main one, with the person's promises and wishes joined to its own", async () => {
  const planner = await made("Planner"), ledger = await made("Ledger");
  expect((await send("PUT", "/api/main-bot", { botId: planner })).status).toBe(200);
  expect(await chosen()).toBe(planner);
  remembers(planner, "commitments.md", "## Open\n- Send the deck · due 2030-01-02 · since 2029-12-01\n- Call the bank\n");
  remembers(planner, "proactive.md", "## Tell me about\n- flight changes\n\n## Quiet hours\n- 22:00 to 07:00\n");
  remembers(ledger, "commitments.md", "## Open\n- call the bank\n- Pay the rent\n");
  remembers(ledger, "proactive.md", "## Never tell me about\n- flight changes\n- newsletters\n\n## Quiet hours\n- 20:00 to 06:00\n");

  expect((await send("PUT", "/api/main-bot", { botId: ledger })).status).toBe(200);

  expect(promises(ledger).open).toEqual([
    { text: "Send the deck", due: "2030-01-02", since: "2029-12-01" }, { text: "Call the bank" }, { text: "Pay the rent" },
  ]);
  expect(wishes(ledger)).toEqual({ tell: ["flight changes"], never: ["newsletters"], quiet: { from: "22:00", to: "07:00" } });
  expect(() => promises(planner)).toThrow(/ENOENT/);
  expect(() => wishes(planner)).toThrow(/ENOENT/);
}, 60_000);

it("keeps the main bot from being deleted or archived until another one took its place", async () => {
  const scout = await made("Scout"), planner = await made("Planner");
  await send("PUT", "/api/main-bot", { botId: scout });
  const refused = await send("DELETE", `/api/bots/${scout}`);
  expect(refused.status).toBe(409);
  expect(await refused.json()).toEqual({ error: "Scout is your main bot. Replace it with a different bot first, then delete it." });
  const kept = await send("PATCH", `/api/bots/${scout}`, { hidden: true });
  expect(kept.status).toBe(400);
  expect(await kept.json()).toEqual({ error: "Scout is your main bot. Replace it with a different bot first, then archive it." });
  await send("PUT", "/api/main-bot", { botId: planner });
  expect((await send("DELETE", `/api/bots/${scout}`)).status).toBe(200);
}, 60_000);

it("leaves the main bot as it was when the asked one is archived or gone", async () => {
  const main = await made("Scout"), archived = await made("Old");
  await send("PUT", "/api/main-bot", { botId: main });
  await send("PATCH", `/api/bots/${archived}`, { hidden: true });
  expect((await send("PUT", "/api/main-bot", { botId: archived })).status).toBe(409);
  expect((await send("PUT", "/api/main-bot", { botId: "nobody" })).status).toBe(404);
  expect(await chosen()).toBe(main);
}, 60_000);
