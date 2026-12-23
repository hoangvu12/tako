import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { startFakeApps, type FakeApps } from "./testing/fake-apps.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { openSse } from "./testing/sse.ts";

const POLL = { timeout: 30_000, interval: 200 };
const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "testing", "fake-claude-cli.ts");
const OLD_CHAT = "Remember the tomato seeds 4f1a.";

let linked: LinkedServers;
let home: LinkedServer;
let laptopC: LinkedServer;
let serverA: LinkedServer;
let scratch: string;
let apps: FakeApps;

type Task = { threadId: string; title: string; archivedAt?: number; hostedOn?: string };
type Listed = { id: string; name: string; threadId: string; defaultBot?: object; hidden?: boolean; color?: string; tasks?: Task[] };

async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const shown = async (server: LinkedServer): Promise<Listed[]> => (await api(server, "GET", "/api/bots?messages=0")).body.bots;
const ownRecords = async (server: LinkedServer): Promise<Listed[]> => (await api(server, "GET", "/api/bots?messages=0", undefined, { "x-dusk-own-only": "1" })).body.bots;
const duskBots = async (server: LinkedServer) => (await shown(server)).filter((bot) => bot.defaultBot && !bot.hidden);
async function opened(server: LinkedServer, botId: string, threadId: string): Promise<{ bot: Listed; texts: string[] }> {
  const answer = await api(server, "POST", `/api/bots/${botId}/tasks/${threadId}?messages=50`);
  expect(answer.status).toBe(200);
  return { bot: answer.body.bot, texts: (answer.body.bot.messages as Array<{ text?: string }>).map((message) => message.text ?? "") };
}
const texts = async (server: LinkedServer, botId: string, threadId: string) => (await opened(server, botId, threadId)).texts;
const devices = async (server: LinkedServer): Promise<Array<{ id: string; online: boolean }>> => (await api(server, "GET", "/api/devices")).body.devices;
const failedMoves = (server: LinkedServer) => readFileSync(server.logPath, "utf8").split("\n").filter((line) => line.startsWith("device move: ") && line.includes(" did not move to "));

const homeOutsideBefore = process.env.DUSK_VERIFY_HOME_OUTSIDE;

beforeAll(async () => {
  process.env.DUSK_VERIFY_HOME_OUTSIDE = "1";
  scratch = mkdtempSync(join(tmpdir(), "dusk-one-bot-"));
  writeFileSync(join(scratch, "calls.json"), JSON.stringify([{ for: "Still there?", server: "agents", name: "session_search", input: { query: "tomato" } },
    ...[["slack", "slack_list_channels"], ["gmail", "gmail_search_email"]].map(([app, action]) => ({ for: "Still there?", server: "apps", name: "run_app_action", input: { app, action, input: {} } }))]));
  apps = await startFakeApps();
  linked = await launchLinkedServers(["home", "laptop-c", "server-a"], { env: { DUSK_APP_CATALOG_DIR: apps.catalogDir }, instances: { claude: { driver: "claudeAgent", displayName: "Fixture", config: { cli: FAKE_CLI },
    environment: { FAKE_CLAUDE_TOOL_CALLS_FILE: join(scratch, "calls.json"), FAKE_CLAUDE_TOOL_RESULTS: join(scratch, "results.jsonl") } } } });
  [home, laptopC, serverA] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
}, 120_000);

afterAll(async () => {
  await linked?.close();
  await apps?.close();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  if (homeOutsideBefore === undefined) delete process.env.DUSK_VERIFY_HOME_OUTSIDE;
  else process.env.DUSK_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

describe("one dusk bot, on Home", () => {
  let oldThread: string;
  let homeDusk: string;

  it("keeps an old Device's dusk bot chats, saved secrets and logins under Home's dusk bot, readable from every app, and removes that bot", async () => {
    const serverADusk = (await ownRecords(serverA)).find((bot) => bot.defaultBot)!;
    oldThread = serverADusk.threadId;
    expect((await api(serverA, "POST", `/api/bots/${serverADusk.id}/messages`, { text: OLD_CHAT, threadId: oldThread })).status).toBeLessThan(300);
    await expect.poll(() => texts(serverA, serverADusk.id, oldThread), POLL).toContain(OLD_CHAT);
    expect((await api(serverA, "POST", `/api/bots/${serverADusk.id}/tasks`, { title: "Future work" })).status).toBeLessThan(300);
    expect((await api(serverA, "POST", "/api/saved-secrets", { label: "Shop API key", bots: [serverADusk.id], value: "fake-shop-key-7c2e" })).status).toBe(200);
    expect((await api(serverA, "POST", "/api/logins", { site: "example.com", username: "owner", password: "fake-password-5d1a", bots: [serverADusk.id] })).status).toBe(201);
    homeDusk = (await ownRecords(home)).find((bot) => bot.defaultBot)!.id;

    expect((await api(home, "PUT", "/api/home", { home: home.id })).status).toBe(200);

    await expect.poll(async () => (await ownRecords(serverA)).filter((bot) => bot.defaultBot || bot.id === serverADusk.id), POLL).toEqual([]);
    for (const server of [home, laptopC, serverA]) {
      await expect.poll(async () => (await shown(server)).find((bot) => bot.id === homeDusk)?.tasks?.find((task) => task.threadId === oldThread), POLL)
        .toMatchObject({ hostedOn: serverA.id, archivedAt: expect.any(Number) });
      expect((await shown(server)).find((bot) => bot.id === homeDusk)?.tasks).toContainEqual(expect.objectContaining({ title: "Future work", hostedOn: serverA.id, archivedAt: expect.any(Number) }));
      expect(await opened(server, homeDusk, oldThread)).toMatchObject({ bot: { id: homeDusk, threadId: oldThread }, texts: expect.arrayContaining([OLD_CHAT]) });
    }
    expect((await api(home, "GET", "/api/saved-secrets")).body.secrets).toMatchObject([{ label: "Shop API key", bots: [homeDusk] }]);
    expect((await api(home, "GET", "/api/logins")).body.logins).toMatchObject([{ username: "owner", bots: [homeDusk] }]);
  }, 120_000);

  const inOldChat = (text: string, botId = homeDusk) => api(serverA, "POST", `/api/bots/${botId}/messages`, { text, threadId: oldThread });
  const results = () => existsSync(join(scratch, "results.jsonl")) ? readFileSync(join(scratch, "results.jsonl"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { name: string; input: { action?: string }; ok: boolean }) : [];
  async function triedInOldChat(botId = homeDusk): Promise<Record<string, boolean>> {
    const before = results().length, replies = async () => (await texts(serverA, botId, oldThread)).filter((text) => text === "hello from fake claude").length, had = await replies();
    await expect.poll(async () => (await inOldChat("Still there?", botId)).status, POLL).toBe(202);
    await expect.poll(replies, POLL).toBe(had + 1);
    return Object.fromEntries(results().slice(before).map(({ name, input, ok }) => [input.action ?? name, ok]));
  }
  const EVERYTHING = { session_search: true, slack_list_channels: true, gmail_search_email: true };

  it("gives an old chat kept on its Device the apps and tools Home's dusk bot has, as they are at each message", async () => {
    for (const app of ["slack", "gmail"]) expect((await api(serverA, "POST", `/api/connectors/apps/${app}/key`, { values: apps.key })).status).toBe(201);
    expect(await triedInOldChat()).toEqual(EVERYTHING);
    expect((await api(home, "PATCH", `/api/bots/${homeDusk}`, { connectorScopes: { apps: { slack: "read" } }, toolScope: { deny: ["mcp:agents:session_search"] } })).status).toBe(200);
    expect(await triedInOldChat()).toEqual({ session_search: false, slack_list_channels: true, gmail_search_email: false });
    expect((await api(home, "PATCH", `/api/bots/${homeDusk}`, { connectorScopes: null, toolScope: null })).status).toBe(200);
    expect(await triedInOldChat()).toEqual(EVERYTHING);
  }, 120_000);

  it("refuses a message in that chat while Home is offline, and says why", async () => {
    await home.stop();
    await expect.poll(async () => (await devices(serverA)).find((device) => device.id === home.id)?.online, POLL).toBe(false);
    const refused = await inOldChat("Still there?");
    await home.start();
    expect(refused).toMatchObject({ status: 409, body: { error: expect.stringContaining("the bot's instructions and memory can't be read: home") } });
    await expect.poll(async () => (await devices(serverA)).find((device) => device.id === home.id)?.online, POLL).toBe(true);
  }, 90_000);

  it("answers there with the engine's own tools only when Home doesn't know the chat's bot, or the bot's device is gone for good", async () => {
    const file = join(serverA.dataDir, "remote-threads.json");
    const kept = readFileSync(file, "utf8");
    const keptAs = async (records: string) => {
      await serverA.stop();
      writeFileSync(file, records);
      await serverA.start();
      await expect.poll(async () => (await devices(serverA)).find((device) => device.id === home.id)?.online, POLL).toBe(true);
    };
    const unknownBot = kept.replaceAll(`"botId": "${homeDusk}"`, `"botId": "unknown-bot"`);
    for (const records of [unknownBot, unknownBot.replaceAll(`"ownerDeviceId": "${home.id}"`, `"ownerDeviceId": "gone-device"`)]) {
      await keptAs(records);
      expect(await triedInOldChat("unknown-bot")).toEqual({});
    }
    await keptAs(kept);
  }, 120_000);

  it("leaves a fresh Device joining Home with no dusk bot of its own, also after a restart", async () => {
    await expect.poll(async () => (await ownRecords(laptopC)).filter((bot) => bot.defaultBot), POLL).toEqual([]);
    await laptopC.stop();
    await laptopC.start();
    expect((await ownRecords(laptopC)).filter((bot) => bot.defaultBot)).toEqual([]);
  }, 120_000);

  it("shows exactly one dusk bot, Home's, on every app", async () => {
    for (const server of [home, laptopC, serverA]) {
      await expect.poll(async () => (await duskBots(server)).map((bot) => bot.id), POLL).toEqual([homeDusk]);
    }
  }, 60_000);

  it("opens a thread Nova started on another Device as Nova's, from every app, and it still runs there", async () => {
    const { bot: nova } = (await api(home, "POST", "/api/bots", { name: "Nova" })).body as { bot: Listed };
    const live = await Promise.all([home, laptopC].map((server) => openSse(`${server.url}/api/events`)));
    const started = await api(home, "POST", `/api/bots/${nova.id}/device-threads`, { device: serverA.id, threadId: nova.threadId, message: "UI cards: implement-spec" });
    expect(started.status).toBe(201);
    const threadId = started.body.threadId as string;
    const novaWithThread = (frame: { kind: string; bot?: Listed }) => frame.kind === "bot" && frame.bot?.id === nova.id && frame.bot.name === "Nova"
      && Boolean(frame.bot.tasks?.some((task) => task.threadId === threadId && task.hostedOn === serverA.id));
    for (const stream of live) {
      await stream.until(novaWithThread, 30_000);
      stream.close();
    }

    for (const server of [home, serverA, laptopC]) {
      await expect.poll(async () => (await shown(server)).find((bot) => bot.id === nova.id)?.tasks?.find((task) => task.threadId === threadId), POLL)
        .toMatchObject({ title: "UI cards: implement-spec", hostedOn: serverA.id });
      const listed = await shown(server);
      expect(listed.filter((bot) => bot.tasks?.some((task) => task.threadId === threadId)).map((bot) => bot.id)).toEqual([nova.id]);
      expect(listed.filter((bot) => bot.hidden)).toEqual([]);
      expect(await opened(server, nova.id, threadId)).toMatchObject({ bot: { id: nova.id, name: "Nova", color: nova.color, threadId }, texts: expect.arrayContaining(["UI cards: implement-spec"]) });
    }

    const reply = `From Laptop C's app ${Date.now()}`;
    expect((await api(laptopC, "POST", `/api/bots/${nova.id}/messages`, { text: reply, threadId })).status).toBeLessThan(300);
    await expect.poll(() => texts(home, nova.id, threadId), POLL).toContain(reply);
    expect((await ownRecords(home)).find((bot) => bot.id === nova.id)?.tasks?.map((task) => task.threadId)).not.toContain(threadId);
  }, 180_000);

  it("moves the dusk bot, with its chats, to a cleaned-up Device chosen as the new Home, trying again only once that Device has been away", async () => {
    const homeChat = `Water the basil ${Date.now()}`;
    const ownThread = (await ownRecords(home)).find((bot) => bot.id === homeDusk)!.threadId;
    expect((await api(home, "POST", `/api/bots/${homeDusk}/messages`, { text: homeChat, threadId: ownThread })).status).toBeLessThan(300);
    await expect.poll(() => texts(home, homeDusk, ownThread), POLL).toContain(homeChat);

    const laptopCBots = join(laptopC.dataDir, "bots.json");
    const before = readFileSync(laptopCBots, "utf8");
    const tailnet = join(dirname(dirname(laptopC.dataDir)), "tailnet.json");
    const laptopCOnline = (online: boolean) => {
      const { nodes } = JSON.parse(readFileSync(tailnet, "utf8")) as { nodes: Array<{ host: string; online?: boolean }> };
      writeFileSync(tailnet, JSON.stringify({ nodes: nodes.map((node) => (node.host === laptopC.host ? { ...node, online } : node)) }));
    };
    const { webhook } = (await api(home, "POST", "/api/webhooks", { name: "Garden sensor", prompt: "Read it.", botId: homeDusk })).body;
    const planned = await api(serverA, "GET", `/api/home/plan?home=${laptopC.id}`);
    expect(planned).toMatchObject({ status: 200, body: { moves: expect.any(String), staysBehind: expect.arrayContaining([{ kind: "webhook", names: [webhook.name] }]) } });
    const homeRecord = (JSON.parse(readFileSync(join(home.dataDir, "bots.json"), "utf8")) as Listed[]).find((bot) => bot.id === homeDusk)!;
    await laptopC.stop();
    writeFileSync(laptopCBots, JSON.stringify([...JSON.parse(before), { ...homeRecord, defaultBot: undefined, chiefOfStaff: undefined, name: "Same id" }]));
    await laptopC.start();
    await expect.poll(async () => (await devices(home)).find((device) => device.id === laptopC.id)?.online, POLL).toBe(true);

    const { confirm } = (await api(serverA, "GET", `/api/home/plan?home=${laptopC.id}`)).body;
    expect((await api(home, "PUT", "/api/home", { home: laptopC.id, confirm })).status).toBe(200);
    await expect.poll(async () => (await api(home, "GET", `/api/device-moves/${homeDusk}`)).body.move, { ...POLL, timeout: 60_000 }).toMatchObject({ state: "failed" });
    await new Promise((resolve) => setTimeout(resolve, 8_000));
    expect(failedMoves(home)).toHaveLength(1);

    expect((await api(laptopC, "DELETE", `/api/bots/${homeDusk}`)).status).toBeLessThan(300);
    expect(failedMoves(home)).toHaveLength(1);
    laptopCOnline(false);
    await expect.poll(async () => (await devices(home)).find((device) => device.id === laptopC.id)?.online, POLL).toBe(false);
    laptopCOnline(true);

    await expect.poll(async () => (await api(home, "GET", `/api/device-moves/${homeDusk}`)).body.move, { ...POLL, timeout: 90_000 }).toMatchObject({ state: "moved", device: { id: laptopC.id } });
    await expect.poll(async () => (await ownRecords(laptopC)).filter((bot) => bot.defaultBot).map((bot) => bot.id), { ...POLL, timeout: 90_000 }).toEqual([homeDusk]);
    for (const server of [home, laptopC, serverA]) {
      await expect.poll(async () => (await duskBots(server)).map((bot) => bot.id), POLL).toEqual([homeDusk]);
      expect(await texts(server, homeDusk, ownThread)).toContain(homeChat);
      expect(await texts(server, homeDusk, oldThread)).toContain(OLD_CHAT);
    }
    expect((await ownRecords(home)).find((bot) => bot.id === homeDusk)).toBeUndefined();
    expect(await triedInOldChat()).toEqual(EVERYTHING);
    const { notifications } = (await api(laptopC, "GET", "/api/notifications")).body as { notifications: Array<{ botId: string; kind: string; body: string }> };
    expect(notifications.filter((one) => one.botId === homeDusk && one.kind === "notice" && one.body.includes("Garden sensor"))).toHaveLength(1);
  }, 180_000);
});
