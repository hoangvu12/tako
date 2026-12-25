import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import type { DevicesView } from "../../packages/shared/device-link.ts";
import { runControlTako } from "../../scripts/control-tako.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 30_000, interval: 250 };
const SOUL = "Always sign off as the archivist 5d1e.";

type Turn = { botId: string; threadId: string; planKey?: string; system: string; prompt: unknown; evidence: Array<{ step?: unknown; response?: { result?: { content: Array<{ text: string }>; isError?: boolean } } }> };
type Bot = { id: string; threadId: string; name: string; deviceOffline?: boolean };
type Entry = { key: string; match: string[]; repeat?: boolean; steps?: unknown[]; reply?: string; gateFile?: string };

let linked: LinkedServers;
let serverA: LinkedServer;
let serverB: LinkedServer;
let planner: Bot;
let narrow: Bot;
let archivist: Bot;
let courier: Bot;
let helper: Bot;
let scribe: Bot;
const plans = new Map<LinkedServer, Record<string, { script: Entry[] }>>();

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}
const listed = async (server: LinkedServer, id: string): Promise<Bot | undefined> => ((await api(server, "GET", "/api/bots?messages=0")).bots as Bot[]).find((one) => one.id === id);
async function newBot(server: LinkedServer, name: string): Promise<Bot> {
  const { id } = (await runControlTako(["new-bot", "--name", name, "--url", server.url]) as { bot: { id: string } }).bot;
  return (await listed(server, id))!;
}

function script(server: LinkedServer, bot: Bot, ...entries: Entry[]): void {
  const plan = plans.get(server) ?? {};
  plans.set(server, plan);
  (plan[bot.id] ??= { script: [{ key: "anything-else", match: [], repeat: true, reply: "Nothing to add." }] }).script.unshift(...entries);
  writeFileSync(server.planPath, JSON.stringify(plan));
}
const turns = (server: LinkedServer): Turn[] => existsSync(`${server.planPath}.evidence.jsonl`)
  ? readFileSync(`${server.planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Turn) : [];
const turn = (server: LinkedServer, key: string) => turns(server).find((one) => one.planKey === key);
const replies = (one: Turn) => one.evidence.flatMap((entry) => entry.step && entry.response?.result ? [{ text: entry.response.result.content.map((part) => part.text).join("\n"), error: entry.response.result.isError === true }] : []);

async function say(server: LinkedServer, bot: Bot, text: string, key: string, untilIdle = true): Promise<Turn> {
  expect((await api(server, "POST", `/api/bots/${bot.id}/messages`, { text })).status).toBeLessThan(300);
  await vi.waitFor(() => { if (!turn(server, key)) throw new Error(`${bot.name} has not taken the ${key} turn`); }, POLL);
  if (untilIdle) await runControlTako(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "60", "--url", server.url]);
  return turn(server, key)!;
}

beforeAll(async () => {
  linked = await launchLinkedServers(["server-a", "server-b"], { scripted: true });
  [serverA, serverB] = linked.servers as [LinkedServer, LinkedServer];
  expect((await api(serverA, "PUT", "/api/home", { home: serverA.id })).status).toBe(200);
  planner = await newBot(serverA, "Planner");
  narrow = await newBot(serverA, "Narrow");
  helper = await newBot(serverA, "Helper");
  scribe = await newBot(serverA, "Scribe");
  archivist = await newBot(serverB, "Archivist");
  courier = await newBot(serverB, "Courier");
  expect((await api(serverB, "PATCH", `/api/bots/${archivist.id}`, { soul: SOUL })).status).toBe(200);
  expect((await api(serverA, "PATCH", `/api/bots/${narrow.id}`, { peers: [archivist.id] })).status).toBe(200);
  await vi.waitFor(async () => {
    for (const id of [archivist.id, courier.id]) if ((await listed(serverA, id))?.deviceOffline !== false) throw new Error("server-a does not list server-b's bots yet");
  }, POLL);
}, 180_000);

afterAll(async () => {
  await linked?.close();
}, 60_000);

describe("teammates on another Device", () => {
  it("lists a bot that lives on another Device, named with that Device", async () => {
    script(serverA, planner, { key: "list", match: ["Check the team 1f3a"], steps: [{ tool: "list_bots", arguments: {} }], reply: "Listed." });
    const [listedText] = replies(await say(serverA, planner, "Check the team 1f3a", "list")).map((one) => one.text);
    expect(listedText).toMatch(new RegExp(`^- Archivist \\[id: ${archivist.id}\\] · server-b · idle`, "m"));
    expect(listedText).toMatch(new RegExp(`^- Narrow \\[id: ${narrow.id}\\] · server-a · idle`, "m"));
  }, 120_000);

  it("keeps a bot set to talk only to certain bots to those, on any Device", async () => {
    script(serverA, narrow,
      { key: "narrow-list", match: ["Check the team 7c1b"], steps: [{ tool: "list_bots", arguments: {} }], reply: "Listed." },
      { key: "narrow-send", match: ["Send it to the courier 3e9f"], steps: [{ arguments: { title: "Work", bot_ids: [courier.id], message: "Carry the parcel 5a2d." }, expectError: true }], reply: "Refused." });
    const [listedText] = replies(await say(serverA, narrow, "Check the team 7c1b", "narrow-list")).map((one) => one.text);
    expect(listedText).toContain(`Archivist [id: ${archivist.id}`);
    expect(listedText).not.toContain("Courier");
    expect(listedText).not.toContain("Planner");

    const [refused] = replies(await say(serverA, narrow, "Send it to the courier 3e9f", "narrow-send"));
    expect(refused).toMatchObject({ error: true, text: expect.stringContaining("Courier is not one of the bots Narrow is set to talk to") });
    expect(turns(serverB).some((one) => one.botId === courier.id)).toBe(false);
  }, 120_000);

  it("has no hand-off depth limit across Devices: a chain past four hops, back to a bot already in it, runs and reports back", async () => {
    const hop = (key: string, match: string, to: Bot, message: string, more: Record<string, unknown> = {}): Entry =>
      ({ key, match: [match], steps: [{ arguments: { bot_ids: [to.id], message, title: "Chain" }, ...more }], reply: `${key} handed on.` });
    script(serverA, planner, hop("hop0", "Start the chain 6b1d", archivist, "Chain hop one 1a1a."), { key: "chain-back", match: ["@Archivist (bot) · report on job"], reply: "The chain is done." });
    script(serverB, archivist, hop("hop1", "Chain hop one 1a1a.", helper, "Chain hop two 2b2b."), { key: "hop5", match: ["Chain hop five 5e5e."], reply: "Chain hop five done." });
    script(serverA, helper, hop("hop2", "Chain hop two 2b2b.", courier, "Chain hop three 3c3c."));
    script(serverB, courier, hop("hop3", "Chain hop three 3c3c.", scribe, "Chain hop four 4d4d."));
    script(serverA, scribe, hop("hop4", "Chain hop four 4d4d.", archivist, "Chain hop five 5e5e."));

    await say(serverA, planner, "Start the chain 6b1d", "hop0");
    await vi.waitFor(() => { if (!turn(serverB, "hop5")) throw new Error("the chain has not reached its fifth hop"); }, { ...POLL, timeout: 60_000 });
    for (const key of ["hop1", "hop2", "hop3", "hop4"]) expect(replies(turn(key === "hop2" || key === "hop4" ? serverA : serverB, key)!)[0]!.error, key).toBe(false);
    await vi.waitFor(() => { if (!turn(serverA, "chain-back")) throw new Error("the chain's results have not come back to the Planner"); }, { ...POLL, timeout: 90_000 });
  }, 180_000);

  it("with that Device stopped, lists its bots as offline with when it was last seen", async () => {
    await serverB.stop();
    await vi.waitFor(async () => {
      const view = (await (await fetch(`${serverA.url}/api/devices`)).json()) as DevicesView;
      if (view.devices.find((device) => device.id === serverB.id)?.online !== false) throw new Error("server-a still lists server-b online");
    }, { timeout: 60_000, interval: 500 });
    script(serverA, planner,
      { key: "list-offline", match: ["Check the team 9a6e"], steps: [{ tool: "list_bots", arguments: {} }], reply: "Listed." });
    const [listedText] = replies(await say(serverA, planner, "Check the team 9a6e", "list-offline")).map((one) => one.text);
    expect(listedText).toMatch(new RegExp(`^- Archivist \\[id: ${archivist.id}\\] · server-b · offline \\(last seen \\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ, (just now|\\d+ min ago)\\)$`, "m"));
  }, 180_000);
});
