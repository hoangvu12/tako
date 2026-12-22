import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const turns = mkdtempSync(join(tmpdir(), "dusk-move-access-"));
const TURNS_END_ONCE_THIS_EXISTS = join(turns, "release");
const ENVIRONMENT = { DUSK_VERIFY_HOME_OUTSIDE: "1", FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: "echo working" }, hold: true }]), FAKE_CLAUDE_RELEASE: TURNS_END_ONCE_THIS_EXISTS };
const OWN_ONLY = { [OWN_ONLY_HEADER]: "1" };
const POLL = { timeout: 60_000, interval: 250 };

let linked: LinkedServers;
let home: LinkedServer;
let laptopC: LinkedServer;

async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { ...headers, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

type Bot = { id: string; label: string };
const grants = async (label: string) => ((await api(home, "GET", "/api/saved-secrets")).body.secrets as any[]).filter((secret) => secret.label === label).map((secret) => secret.bots);
const livesOn = async (server: LinkedServer, bot: Bot) => ((await api(server, "GET", "/api/bots?messages=0", undefined, OWN_ONLY)).body.bots as any[]).some((one) => one.id === bot.id && !one.movedTo);
const hasCopy = async (server: LinkedServer, bot: Bot) => ((await api(server, "GET", "/api/bots?messages=0", undefined, OWN_ONLY)).body.bots as any[]).some((one) => one.id === bot.id);

async function botWithSecret(server: LinkedServer, name: string): Promise<Bot> {
  const { id } = (await api(server, "POST", "/api/bots", { name })).body.bot;
  const label = `${name} key`;
  await expect.poll(async () => (await api(server, "POST", "/api/saved-secrets", { label, bots: [id], value: `fake-${name}-value` })).status, { timeout: 15_000 }).toBe(200);
  expect(await grants(label)).toEqual([[id]]);
  return { id, label };
}

async function startMove(bot: Bot, from: LinkedServer, to: LinkedServer): Promise<void> {
  const { confirm } = (await api(from, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${to.id}`)).body;
  expect((await api(from, "POST", `/api/device-moves/${bot.id}`, { deviceId: to.id, confirm })).status).toBe(202);
}

async function move(bot: Bot, from: LinkedServer, to: LinkedServer): Promise<void> {
  await startMove(bot, from, to);
  await expect.poll(async () => (await api(from, "GET", `/api/device-moves/${bot.id}`)).body.move?.state, POLL).toBe("moved");
}

async function moveHalfway(bot: Bot, from: LinkedServer, to: LinkedServer): Promise<void> {
  rmSync(TURNS_END_ONCE_THIS_EXISTS, { force: true });
  expect((await api(from, "POST", `/api/bots/${bot.id}/messages`, { text: "Keep working." })).status).toBe(202);
  expect((await api(from, "POST", `/api/device-moves/${bot.id}`, { deviceId: to.id })).status).toBe(202);
  await expect.poll(() => hasCopy(to, bot), POLL).toBe(true);
}

async function deletedForReal(server: LinkedServer, bot: Bot): Promise<void> {
  expect((await api(server, "DELETE", `/api/bots/${bot.id}`, undefined, OWN_ONLY)).status).toBe(200);
  await expect.poll(() => grants(bot.label), POLL).toEqual([]);
}

beforeAll(async () => {
  Object.assign(process.env, ENVIRONMENT);
  linked = await launchLinkedServers(["home", "laptop-c"]);
  [home, laptopC] = linked.servers as [LinkedServer, LinkedServer];
  expect((await api(laptopC, "PUT", "/api/home", { home: home.id })).status).toBe(200);
}, 120_000);

beforeEach(() => writeFileSync(TURNS_END_ONCE_THIS_EXISTS, ""));

afterAll(async () => {
  await linked?.close();
  for (const key of Object.keys(ENVIRONMENT)) delete process.env[key];
  rmSync(turns, { recursive: true, force: true });
}, 60_000);

describe.skipIf(process.platform === "win32")("what a bot may use, while it moves", () => {
  it.each([
    { name: "Heron", from: () => laptopC, to: () => home, restarts: () => home, what: "Home, receiving it, restarts" },
    { name: "Egret", from: () => laptopC, to: () => home, restarts: () => laptopC, what: "the device it leaves restarts and Home discards the copy" },
    { name: "Stork", from: () => home, to: () => laptopC, restarts: () => laptopC, what: "the device receiving it from Home restarts" },
    { name: "Crane", from: () => home, to: () => laptopC, restarts: () => home, what: "Home, which it leaves, restarts and the other device discards the copy" },
  ])("keeps its saved secret when the move stops halfway: $what", async ({ name, from, to, restarts }) => {
    const bot = await botWithSecret(from(), name);
    await moveHalfway(bot, from(), to());
    await restarts().stop();
    await restarts().start();
    writeFileSync(TURNS_END_ONCE_THIS_EXISTS, "");
    await expect.poll(() => hasCopy(to(), bot), POLL).toBe(false);
    await expect.poll(() => livesOn(from(), bot), POLL).toBe(true);
    await expect.poll(async () => (await api(from(), "GET", `/api/device-moves/${bot.id}`)).body.move?.state, POLL).toBe("failed");
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(await grants(bot.label)).toEqual([[bot.id]]);
    await deletedForReal(from(), bot);
  }, 240_000);

  it("keeps its saved secret there and back, and loses it once deleted, even with an entry a crash left saying it moved out", async () => {
    const bot = await botWithSecret(laptopC, "Plover");
    await move(bot, laptopC, home);
    expect(await grants(bot.label)).toEqual([[bot.id]]);
    const entries = join(laptopC.dataDir, "moved-out.json");
    const leftByCrash = readFileSync(entries, "utf8");
    await move(bot, home, laptopC);
    expect(await grants(bot.label)).toEqual([[bot.id]]);
    await laptopC.stop();
    writeFileSync(entries, leftByCrash);
    await laptopC.start();
    await deletedForReal(laptopC, bot);
    expect((await api(laptopC, "POST", `/api/bots/${bot.id}/messages`, { text: "Still there?" }, OWN_ONLY)).status).toBe(404);
  }, 240_000);

  const rewrite = (server: LinkedServer, file: string, change: (held: any) => unknown) => {
    const path = join(server.dataDir, file);
    writeFileSync(path, JSON.stringify(change(JSON.parse(readFileSync(path, "utf8")))));
  };

  it("keeps its saved secret when the device it arrives on fails while making it", async () => {
    const bot = await botWithSecret(laptopC, "Curlew");
    const defaults = async (skills: object[]) => {
      await home.stop();
      rewrite(home, "config.json", (config) => ({ ...config, newBotDefaults: { profile: {}, memory: {}, skills, routines: [] } }));
      await home.start();
    };
    await defaults([{ name: "tidy-desk", description: "", warnings: [], source: "test", text: "---\nname: another-name\ndescription: Tidies.\n---\nTidy.", enabled: false }]);
    expect((await api(home, "POST", "/api/bots", { id: bot.id, name: "Curlew" }, OWN_ONLY)).body.error).toContain("Skill name does not match");
    await defaults([]);
    expect(await hasCopy(home, bot)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect(await grants(bot.label)).toEqual([[bot.id]]);
    await deletedForReal(laptopC, bot);
  }, 120_000);

  it("stays where it was when the device it comes back to can't take in all of it, starts nothing there, and moves on the next try", async () => {
    const bot = await botWithSecret(laptopC, "Dunlin");
    expect((await api(laptopC, "PUT", "/api/connectors/gmail/account-choice", { accountId: "ca_work", botId: bot.id })).status).toBe(200);
    const { webhook, credential } = (await api(laptopC, "POST", "/api/webhooks", { name: "Dunlin form", prompt: "Read it.", botId: bot.id })).body;
    const post = (key: string) => fetch(credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: "{}" });
    await move(bot, laptopC, home);
    const { routine } = (await api(home, "POST", "/api/routines", { name: "Dunlin digest", prompt: "Sum up.", botId: bot.id, schedule: { type: "daily", time: "09:00", weekdays: [1] } })).body;
    const starters = async () => ({
      message: (await api(laptopC, "POST", `/api/bots/${bot.id}/messages`, { text: "Awake?" }, OWN_ONLY)).status,
      webhook: ((await api(laptopC, "GET", "/api/webhooks", undefined, OWN_ONLY)).body.webhooks as any[]).find((one) => one.id === webhook.id).enabled,
      routine: ((await api(laptopC, "GET", "/api/routines", undefined, OWN_ONLY)).body.routines as any[]).find((one) => one.id === routine.id)?.enabled,
    });
    const choices = join(laptopC.dataDir, "connector-accounts.json");
    rmSync(choices, { force: true });
    mkdirSync(choices);
    await startMove(bot, home, laptopC);
    const moveState = async () => (await api(home, "GET", `/api/device-moves/${bot.id}`)).body.move?.state;
    await expect.poll(moveState, POLL).toBe("failed");
    await expect.poll(() => hasCopy(laptopC, bot), POLL).toBe(false);
    expect(await livesOn(home, bot)).toBe(true);
    expect(await starters()).toEqual({ message: 409, webhook: false, routine: undefined });
    expect((await post("early")).status).not.toBe(202);
    rmSync(choices, { recursive: true });
    await startMove(bot, home, laptopC);
    await expect.poll(moveState, POLL).toBe("moved");
    expect(await livesOn(laptopC, bot)).toBe(true);
    expect(await starters()).toEqual({ message: 202, webhook: true, routine: true });
    expect((await post("late")).status).toBe(202);
    await expect.poll(async () => ((await api(laptopC, "GET", "/api/bots?messages=0", undefined, OWN_ONLY)).body.bots as any[]).find((one) => one.id === bot.id).busy, POLL).toBe(false);
    expect((await api(laptopC, "GET", "/api/connectors/account-choices", undefined, OWN_ONLY)).body.bots[bot.id]).toEqual({ gmail: "ca_work" });
    expect(await grants(bot.label)).toEqual([[bot.id]]);
    await deletedForReal(laptopC, bot);
    expect((await api(laptopC, "POST", `/api/bots/${bot.id}/messages`, { text: "Still there?" }, OWN_ONLY)).status).toBe(404);
  }, 240_000);

  it("keeps its saved secret when the server clears a copy an earlier version left behind", async () => {
    const bot = await botWithSecret(laptopC, "Godwit");
    await laptopC.stop();
    rewrite(laptopC, "bots.json", (bots: any[]) => bots.map((one) => one.id === bot.id ? { ...one, hidden: true, movedTo: { team: { id: home.id, name: "home" }, state: "moved", at: Date.now() } } : one));
    await laptopC.start();
    expect(await hasCopy(laptopC, bot)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(await grants(bot.label)).toEqual([[bot.id]]);
  }, 120_000);
});
