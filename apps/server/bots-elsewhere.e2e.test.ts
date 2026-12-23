import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { launchLinkedServers, recentlyOfflineError, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";

const POLL = { timeout: 20_000, interval: 250 };
interface Bot { id: string; threadId: string; name: string }

let linked: LinkedServers;
let home: LinkedServer;
let laptop: LinkedServer;
let homeBot: Bot;
let laptopBot: Bot;
let gates: string;
let gate: string;

async function api(server: LinkedServer, method: string, path: string, body?: unknown, token?: string): Promise<any> {
  const res = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}
const botOf = async (server: LinkedServer, id: string) => (await api(server, "GET", "bots?messages=0")).bots.find((one: { id: string }) => one.id === id);
const idle = async (server: LinkedServer, bot: Bot) => (await botOf(server, bot.id))?.busy === false;
const on = (server: LinkedServer, path: string) => `${path}${path.includes("?") ? "&" : "?"}onDevice=${server.id}`;

async function whileOffline(server: LinkedServer, check: () => Promise<void>): Promise<void> {
  await server.stop();
  try {
    await check();
  } finally {
    await server.start();
  }
}

beforeAll(async () => {
  gates = mkdtempSync(join(tmpdir(), "dusk-bots-elsewhere-"));
  gate = join(gates, "finish");
  writeFileSync(gate, "");
  linked = await launchLinkedServers(["home-a", "laptop-c"], { env: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate } });
  [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  await api(home, "PUT", "home", { home: home.id });
  homeBot = (await api(home, "POST", "bots", { name: "Writer" })).bot;
  laptopBot = (await api(laptop, "POST", "bots", { name: "Scout" })).bot;
  await vi.waitFor(async () => { if (!await botOf(home, laptopBot.id) || !await botOf(laptop, homeBot.id)) throw new Error("the devices do not list each other's bots yet"); }, POLL);
  await api(home, "POST", `bots/${homeBot.id}/messages`, { text: "The walrus report from Writer", threadId: homeBot.threadId });
  await api(laptop, "POST", `bots/${laptopBot.id}/messages`, { text: "The walrus report from Scout", threadId: laptopBot.threadId });
  await vi.waitFor(async () => { if (!await idle(home, homeBot) || !await idle(laptop, laptopBot)) throw new Error("the first replies are not done"); }, POLL);
}, 120_000);

afterAll(async () => {
  await linked?.close();
  rmSync(gates, { recursive: true, force: true });
}, 60_000);

describe.each([
  { from: "Home", here: () => home, there: () => laptop, bot: () => laptopBot, own: () => homeBot },
  { from: "the laptop", here: () => laptop, there: () => home, bot: () => homeBot, own: () => laptopBot },
])("a bot on the other device, used from $from", ({ here, there, bot, own }) => {
  it("is found by search, everywhere and in its own chat, within the limit", async () => {
    const threads = async (query: string) => (await api(here(), "GET", `search?${query}`)).hits.map((hit: { threadId: string }) => hit.threadId);
    expect(new Set(await threads("q=walrus"))).toEqual(new Set([bot().threadId, own().threadId]));
    expect(await threads("q=walrus&limit=1")).toHaveLength(1);
    expect(new Set(await threads(`q=walrus&threadId=${bot().threadId}`))).toEqual(new Set([bot().threadId]));
  });

  it("keeps the account picked for it, beside the picks of the bots here", async () => {
    await api(here(), "PUT", "connectors/gmail/account-choice", { accountId: "own-mail", botId: own().id });
    const saved = await api(here(), "PUT", "connectors/gmail/account-choice", { accountId: "work-mail", botId: bot().id });
    expect(saved).toMatchObject({ status: 200, bots: { [own().id]: { gmail: "own-mail" }, [bot().id]: { gmail: "work-mail" } } });
    expect((await api(there(), "GET", on(there(), "connectors/account-choices"))).bots).toMatchObject({ [bot().id]: { gmail: "work-mail" } });
    expect((await api(here(), "GET", on(here(), "connectors/account-choices"))).bots).not.toHaveProperty(bot().id);
    expect((await api(here(), "GET", "connectors/account-choices")).bots[bot().id]).toEqual({ gmail: "work-mail" });
    await api(here(), "PUT", "connectors/gmail/account-choice", { accountId: null, botId: bot().id });
    await api(here(), "PUT", "connectors/gmail/account-choice", { accountId: null, botId: own().id });
  });

  it("counts in one usage total, split by device, in every usage view", async () => {
    const usage = await api(here(), "GET", "usage");
    const parts = [await api(home, "GET", on(home, "usage")), await api(laptop, "GET", on(laptop, "usage"))];
    expect(usage.total.turns).toBe(parts[0].total.turns + parts[1].total.turns);
    expect(new Map(usage.devices.map((one: any) => [one.id, one.total.turns]))).toEqual(new Map([[home.id, parts[0].total.turns], [laptop.id, parts[1].total.turns]]));
    expect(usage.groups.map((group: { key: string }) => group.key)).toEqual(expect.arrayContaining([`bot:${bot().id}`, `bot:${own().id}`]));
    const battery = await api(here(), "GET", "usage/battery");
    expect(battery.rows.map((row: { id: string }) => row.id)).toEqual(expect.arrayContaining([bot().id, own().id]));
    expect(battery.rows.filter((row: { kind: string }) => row.kind === "bot").reduce((sum: number, row: { share: number }) => sum + row.share, 0)).toBeCloseTo(1);
    const daily = await api(here(), "GET", "usage/daily?days=7&tz=0");
    expect(daily.series.map((one: { botId: string }) => one.botId)).toEqual(expect.arrayContaining([bot().id, own().id]));
    const traces = await api(here(), "GET", "usage/traces");
    const theirs = traces.roots.find((root: { bots: Array<{ id: string }> }) => root.bots.some((one) => one.id === bot().id));
    expect(await api(here(), "GET", `usage/traces/${encodeURIComponent(theirs.id)}?at=${theirs.startedAt}`)).toMatchObject({ status: 200, root: { id: theirs.id } });
    const first = await api(here(), "GET", "usage/traces?limit=1");
    const second = await api(here(), "GET", `usage/traces?limit=1&offset=${first.next}`);
    expect([first.roots[0].id, second.roots[0].id]).toEqual(traces.roots.slice(0, 2).map((root: { id: string }) => root.id));
    const csv = await (await fetch(`${here().url}/api/usage.csv`)).text();
    expect(csv.split("\n").filter((line) => line.startsWith("time,"))).toHaveLength(1);
    expect(csv).toContain(",Writer,");
    expect(csv).toContain(",Scout,");
  });

  it("takes a spending cap, and so does its routine", async () => {
    const { routine } = await api(here(), "POST", "routines", { name: "Capped", prompt: "Hi", botId: bot().id, schedule: { type: "once", at: Date.now() + 3_600_000 } });
    expect((await api(here(), "PUT", "usage/caps", { kind: "bot", id: bot().id, usd: 7 })).status).toBe(200);
    expect((await api(here(), "PUT", "usage/caps", { kind: "routine", id: routine.id, usd: 3 })).status).toBe(200);
    const battery = await api(there(), "GET", on(there(), "usage/battery"));
    expect(battery.rows.find((row: { id: string }) => row.id === bot().id)).toMatchObject({ capUsd: 7 });
    expect(await api(here(), "GET", `routines/${routine.id}/forecast`)).toMatchObject({ status: 200, capUsd: 3 });
    await api(here(), "PUT", "usage/caps", { kind: "bot", id: bot().id, usd: null });
    await api(here(), "DELETE", `routines/${routine.id}`);
  });

  it("goes into a section together with a bot from here", async () => {
    const name = `Desk ${here().host}`;
    const made = await api(here(), "POST", "sidebar-sections", { name, botIds: [own().id, bot().id] });
    expect(made.status, JSON.stringify(made)).toBe(200);
    expect(made.bots.map((one: { id: string }) => one.id).sort()).toEqual([own().id, bot().id].sort());
    for (const server of [home, laptop]) await expect.poll(async () => [(await botOf(server, own().id)).section, (await botOf(server, bot().id)).section], POLL).toEqual([name, name]);
    expect((await api(here(), "PUT", `sidebar-sections?section=${encodeURIComponent(name)}`, { addBotIds: [], removeBotIds: [own().id, bot().id] })).status).toBe(200);
    for (const server of [home, laptop]) await expect.poll(async () => [(await botOf(server, own().id)).section, (await botOf(server, bot().id)).section], POLL).toEqual([undefined, undefined]);
  }, 60_000);

  it("continues after its usage limit resets", async () => {
    const made = await api(here(), "POST", "limit-resets/continue", { botId: bot().id, threadId: bot().threadId });
    expect(made).toMatchObject({ status: 201, routine: { botId: bot().id } });
    expect((await api(there(), "GET", on(there(), "routines"))).routines.map((one: { id: string }) => one.id)).toContain(made.routine.id);
    await api(here(), "DELETE", `routines/${made.routine.id}`);
  });

  it("is exported when it is the one chosen, and refused together with a bot from here", async () => {
    const chosen = await api(here(), "POST", "teams/export", { botIds: [bot().id] });
    expect(chosen.team.members.map((one: { name: string }) => one.name)).toEqual([bot().name]);
    expect(await api(here(), "POST", "teams/export", { botIds: [own().id, bot().id] })).toMatchObject({ status: 409, error: expect.stringContaining("different devices") });
  });

  it("is found by a bot's general search without naming its device", async () => {
    const dump = join(here().dataDir, "fake-claude-dump.json");
    rmSync(dump, { force: true });
    rmSync(gate, { force: true });
    try {
      await api(here(), "POST", `bots/${own().id}/messages`, { text: "Look it up", threadId: own().threadId });
      const token = await vi.waitFor(() => agentsEnv(JSON.parse(readFileSync(dump, "utf8")).mcpConfig.mcpServers.agents).DUSK_COMMS_TOKEN!, POLL);
      const found = await api(here(), "POST", "internal/dusk-action", { action: "search", input: { q: "walrus" } }, token);
      expect(found.text).toContain(bot().threadId);
    } finally {
      writeFileSync(gate, "");
    }
    await expect.poll(() => idle(here(), own()), POLL).toBe(true);
  }, 60_000);
});

describe("while the other device is offline", () => {
  it("refuses what the laptop's bot would have to answer, by name, and changes nothing", async () => {
    const { routine } = await api(laptop, "POST", "routines", { name: "Later", prompt: "Hi", botId: laptopBot.id, schedule: { type: "once", at: Date.now() + 3_600_000 } });
    await expect.poll(async () => (await api(home, "GET", "routines")).routines.some((one: { id: string }) => one.id === routine.id), POLL).toBe(true);
    await whileOffline(laptop, async () => {
      const message = { threadId: laptopBot.threadId, messageId: "m1" };
      const changes: Array<[string, string, unknown]> = [
        ["PUT", "connectors/gmail/account-choice", { accountId: "lost-mail", botId: laptopBot.id }],
        ["POST", "sidebar-sections", { name: "Half", botIds: [homeBot.id, laptopBot.id] }],
        ["PUT", "usage/caps", { kind: "bot", id: laptopBot.id, usd: 1 }],
        ["POST", "limit-resets/after-reset", { routineId: routine.id, engine: "claude" }],
        ["POST", "browser-sites/sign-out", { bot: laptopBot.id }],
        ["POST", "proactive/stop", message],
        ["POST", "offers/answer", { ...message, offerId: "o1", answer: "do" }],
        ["POST", "helpers/suggestion/not-now", message],
        ["POST", "watch/suggestion", { ...message, answer: "on" }],
        ["DELETE", `storage/bot-files/${laptopBot.id}/${laptopBot.threadId}`, undefined],
        ["POST", `device-moves/${laptopBot.id}`, { deviceId: home.id }],
      ];
      const answers = await Promise.all(changes.map(async ([method, path, body]) => ({ path, ...await api(home, method, path, body) })));
      expect(answers).toEqual(changes.map(([, path]) => ({ path, status: 503, error: expect.stringMatching(recentlyOfflineError("laptop-c", ", so nothing was changed.")) })));
      expect((await botOf(home, homeBot.id)).section).toBeUndefined();
      expect((await api(home, "GET", "sidebar-sections")).sections).not.toContain("Half");
      const missing = [{ id: laptop.id, name: "laptop-c" }];
      for (const path of ["search?q=walrus", "usage", "usage/traces"]) expect(await api(home, "GET", path), path).toMatchObject({ status: 200, missingDevices: missing });
    });
    expect((await api(laptop, "GET", on(laptop, "connectors/account-choices"))).bots).toEqual({});
  }, 90_000);

  it("says Home is away when a secret is saved from the laptop", async () => {
    await whileOffline(home, async () => {
      expect(await api(laptop, "POST", "saved-secrets", { label: "Key", bots: [homeBot.id], value: "fixture" })).toMatchObject({ status: 503, error: expect.stringMatching(/^home-a is offline .*It is Home/) });
      expect(await api(laptop, "POST", "logins", { site: "example.com", username: "owner", password: "fixture", bots: "all" })).toEqual({ status: 503, error: expect.stringMatching(/^Home is offline/) });
    });
  }, 90_000);
});

it("starts a bot's move from the device it goes to, and follows it there to the end", async () => {
  await expect.poll(async () => (await botOf(home, laptopBot.id))?.deviceOffline, POLL).toBe(false);
  expect(await api(home, "POST", `device-moves/${laptopBot.id}`, { deviceId: home.id })).toMatchObject({ status: 202 });
  await expect.poll(async () => (await api(home, "GET", `device-moves/${laptopBot.id}`)).move?.state, { timeout: 40_000, interval: 250 }).toBe("moved");
  expect((await api(home, "GET", on(home, "bots?messages=0"))).bots.map((one: { id: string }) => one.id)).toContain(laptopBot.id);
}, 60_000);
