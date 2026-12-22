import { writeFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, expect, it } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 60_000, interval: 250 };
const DAILY = { type: "daily", time: "09:00", weekdays: [1], timezone: "UTC" };

let linked: LinkedServers;
let laptopC: LinkedServer;
let desktopF: LinkedServer;

async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}/api/${path}`, { method, headers: { ...headers, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
async function ok(...asked: Parameters<typeof api>): Promise<any> {
  const answer = await api(...asked);
  expect(answer.status, `${asked[1]} ${asked[2]}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
}
const botOn = async (server: LinkedServer, id: string) => ((await ok(server, "GET", "bots?messages=0", undefined, { [OWN_ONLY_HEADER]: "1" })).bots as any[]).find((bot) => bot.id === id);
const moveState = async (server: LinkedServer, id: string) => (await ok(server, "GET", `device-moves/${id}`)).move?.state;
const said = async (server: LinkedServer, threadId: string) => ((await ok(server, "GET", `threads/${threadId}/messages?limit=100`)).messages as any[]).filter((message) => message.kind === "text").map((message) => message.text as string);

beforeAll(async () => {
  linked = await launchLinkedServers(["laptop-c", "desktop-f"], { scripted: true, wires: true });
  [laptopC, desktopF] = linked.servers as [LinkedServer, LinkedServer];
}, 120_000);

afterAll(async () => { await linked?.close(); }, 60_000);

const lettingThrough: Array<() => void> = [];
afterEach(() => { for (const letThrough of lettingThrough.splice(0)) letThrough(); });

async function botWithItsThings(name: string) {
  const { bot } = await ok(laptopC, "POST", "bots", { name, section: "Birds" });
  const { routine } = await ok(laptopC, "POST", "routines", { name: "Morning note", prompt: "Say good morning.", botId: bot.id, enabled: true, schedule: DAILY });
  return { bot, routine };
}
async function startMove(botId: string): Promise<void> {
  const asked = await api(laptopC, "POST", `device-moves/${botId}`, { deviceId: desktopF.id });
  expect(asked.status === 409 ? await api(laptopC, "POST", `device-moves/${botId}`, { deviceId: desktopF.id, confirm: asked.body.confirm }) : asked).toMatchObject({ status: 202 });
}

const writesTo = (bot: { id: string; threadId: string }, routine: { id: string }): Array<[method: string, path: string, body?: unknown]> => [
  ["PATCH", `bots/${bot.id}`, { name: "Renamed" }],
  ["PUT", "connectors/gmail/account-choice", { accountId: "ca_work", botId: bot.id }],
  ["POST", "routines", { name: "Evening note", prompt: "Say good night.", botId: bot.id, schedule: DAILY }],
  ["PATCH", `routines/${routine.id}`, { name: "Later note" }],
  ["POST", "webhooks", { name: "Sales form", prompt: "Read it.", botId: bot.id }],
  ["POST", `bots/${bot.id}/messages`, { text: "Are you there?" }],
  ["POST", `bots/${bot.id}/tasks`, { title: "New chat" }],
  ["POST", `bots/${bot.id}/library/facts`, { type: "world", fact: "Sam drinks green tea.", meta: { kind: "person", name: "Sam" } }],
  ["PUT", "usage/caps", { kind: "bot", id: bot.id, usd: 5 }],
  ["DELETE", `bots/${bot.id}`],
];
const refused = (name: string) => ({ status: 409, body: { error: `${name} is moving to desktop-f. It's ready there in a moment.` } });

it("refuses every change to a bot from its last copy until it lives on the other device, whoever makes it", async () => {
  const { bot, routine } = await botWithItsThings("Kestrel");
  const { bot: lead } = await ok(laptopC, "POST", "bots", { name: "Lead" });
  writeFileSync(laptopC.planPath, JSON.stringify({ [lead.id]: { script: [{ key: "ask", match: ["Ask Kestrel"], reply: "Done.", steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [bot.id], message: "Count the shelves." }, expectError: true }] }] } }));
  const letDoneThrough = linked.wires[1]!.hold(({ route }) => route === "bot-move-done");
  lettingThrough.push(letDoneThrough);
  await startMove(bot.id);
  await expect.poll(() => linked.wires[1]!.passed.some(({ route }) => route === "bot-move-done"), POLL).toBe(true);

  for (const server of [laptopC, desktopF]) {
    for (const [method, path, body] of writesTo(bot, routine)) expect({ path, ...await api(server, method, path, body) }).toEqual({ path, ...refused("Kestrel") });
  }
  expect(await api(laptopC, "POST", "saved-secrets", { label: "Shop key", bots: [bot.id], value: "fake-shop-key" })).toEqual(refused("Kestrel"));
  expect(await api(laptopC, "DELETE", "sidebar-sections?section=Birds")).toEqual(refused("Kestrel"));
  await ok(laptopC, "POST", `bots/${lead.id}/messages`, { text: "Ask Kestrel to count the shelves." });
  await expect.poll(() => said(laptopC, lead.threadId), POLL).toContain("Done.");
  expect((await botOn(laptopC, bot.id)).tasks).toHaveLength(1);
  await ok(laptopC, "PATCH", `bots/${lead.id}`, { name: "Leader" });

  letDoneThrough();
  await expect.poll(() => moveState(laptopC, bot.id), POLL).toBe("moved");
  expect(await botOn(desktopF, bot.id)).toMatchObject({ name: "Kestrel", tasks: [{ threadId: bot.threadId }] });
  expect(((await ok(desktopF, "GET", "routines")).routines as any[]).filter((one) => one.botId === bot.id)).toMatchObject([{ name: "Morning note", enabled: true }]);
  await expect.poll(async () => (await api(laptopC, "PATCH", `bots/${bot.id}`, { name: "Renamed" })).status, POLL).toBe(200);
  expect((await botOn(desktopF, bot.id)).name).toBe("Renamed");
}, 240_000);

it("takes changes again as soon as the move has failed", async () => {
  const { bot, routine } = await botWithItsThings("Wren");
  lettingThrough.push(linked.wires[1]!.answerInstead(({ route }) => route === "bot-move-done", { status: 409, error: "Not now." }));
  const letPartsThrough = linked.wires[1]!.hold(({ route }) => route === "bot-move-part");
  lettingThrough.push(letPartsThrough);
  await startMove(bot.id);
  await expect.poll(async () => (await botOn(laptopC, bot.id)).movedTo?.state, POLL).toBe("moving");
  expect(await api(laptopC, "PATCH", `bots/${bot.id}`, { name: "Renamed" })).toEqual(refused("Wren"));

  letPartsThrough();
  await expect.poll(() => moveState(laptopC, bot.id), POLL).toBe("failed");
  for (const [method, path, body] of writesTo(bot, routine)) expect((await api(laptopC, method, path, body)).status, path).toBeLessThan(300);
}, 240_000);
