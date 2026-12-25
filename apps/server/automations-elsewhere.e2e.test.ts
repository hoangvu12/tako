import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { launchLinkedServers, recentlyOfflineError, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";
import { openSse } from "./testing/sse.ts";

const POLL = { timeout: 20_000, interval: 250 };
const RUN_AND_RETRY = { timeout: 45_000, interval: 250 };
const LATER = () => Date.now() + 3_600_000;
interface Bot { id: string; threadId: string }

let linked: LinkedServers;
let home: LinkedServer;
let laptop: LinkedServer;
let homeBot: Bot;
let laptopBot: Bot;
let gates: string;
let gate: string;

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}
const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);
const once = (botId: string, name: string) => ({ name, prompt: "Say hello", botId, schedule: { type: "once", at: LATER() } });
const newBot = async (server: LinkedServer, name: string): Promise<Bot> => (await api(server, "POST", "bots", { name })).bot;
const knows = async (server: LinkedServer, id: string) => ids((await api(server, "GET", "bots?messages=0")).bots).includes(id);

async function untilRelaying(here: LinkedServer, there: LinkedServer, botId: string): Promise<void> {
  const live = await openSse(`${here.url}/api/events`);
  try {
    await vi.waitFor(async () => {
      const { routine } = await api(there, "POST", "routines", once(botId, "Probe"));
      await api(there, "DELETE", `routines/${routine.id}`);
      await live.until((frame) => frame.kind === "routine.deleted" && frame.routineId === routine.id, 500);
    }, POLL);
  } finally {
    live.close();
  }
}

const keepMainThreadOutOfTheQueue = async (server: LinkedServer, bot: Bot) => expect((await api(server, "PATCH", `bots/${bot.id}`, { mainThreadChoice: bot.threadId })).status).toBe(200);

async function turnToken(server: LinkedServer, { id, threadId }: Bot): Promise<string> {
  await expect.poll(async () => (await api(server, "GET", "bots?messages=0")).bots.find((bot: { id: string }) => bot.id === id).busy ?? false, POLL).toBe(false);
  rmSync(gate, { force: true });
  const dump = join(server.dataDir, "fake-claude-dump.json");
  rmSync(dump, { force: true });
  await api(server, "POST", `bots/${id}/messages`, { text: "Tell me when the report is ready", threadId });
  return await vi.waitFor(() => agentsEnv(JSON.parse(readFileSync(dump, "utf8")).mcpConfig.mcpServers.agents).DUSK_COMMS_TOKEN!, POLL);
}

beforeAll(async () => {
  gates = mkdtempSync(join(tmpdir(), "dusk-automations-"));
  gate = join(gates, "finish");
  writeFileSync(gate, "");
  linked = await launchLinkedServers(["home-a", "laptop-c"], { env: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate } });
  [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  await api(home, "PUT", "home", { home: home.id });
  homeBot = await newBot(home, "Writer");
  laptopBot = await newBot(laptop, "Scout");
  await Promise.all([[home, laptop, laptopBot], [laptop, home, homeBot]].map(([here, there, bot]) => untilRelaying(here as LinkedServer, there as LinkedServer, (bot as Bot).id)));
  await vi.waitFor(async () => { if (!await knows(home, laptopBot.id) || !await knows(laptop, homeBot.id)) throw new Error("the devices do not list each other's bots yet"); }, POLL);
}, 120_000);

afterAll(async () => {
  await linked?.close();
  rmSync(gates, { recursive: true, force: true });
}, 60_000);

describe.each([
  { from: "Home", to: "the laptop", here: () => home, there: () => laptop, bot: () => laptopBot, own: () => homeBot },
  { from: "the laptop", to: "Home", here: () => laptop, there: () => home, bot: () => homeBot, own: () => laptopBot },
])("automations of a bot on $to, used from $from", ({ here, there, bot, own }) => {
  it("creates, lists, edits, runs, stops and deletes a routine where its bot lives, live on both", async () => {
    const live = await openSse(`${here().url}/api/events`);
    try {
      const made = await api(here(), "POST", "routines", once(bot().id, "Morning note"));
      expect(made).toMatchObject({ status: 201, routine: { botId: bot().id } });
      const id = made.routine.id as string;
      const mine = (await api(here(), "POST", "routines", once(own().id, "Own note"))).routine.id as string;
      await live.until((frame) => frame.kind === "routine" && frame.routine.id === id);
      expect(ids((await api(there(), "GET", `routines?onDevice=${there().id}`)).routines)).toContain(id);
      const listed = ids((await api(here(), "GET", "routines")).routines);
      expect(listed.filter((one) => one === id || one === mine).sort()).toEqual([id, mine].sort());
      expect(ids((await api(here(), "GET", "boot?messages=0")).routines.routines)).toContain(id);

      expect(await api(here(), "PATCH", `routines/${id}`, { name: "Evening note" })).toMatchObject({ status: 200, routine: { name: "Evening note" } });
      expect(await api(here(), "PATCH", `routines/${id}`, { botId: own().id })).toMatchObject({ status: 409, error: expect.stringContaining(there().host) });
      expect((await api(there(), "GET", "routines")).routines.find((one: { id: string }) => one.id === id)).toMatchObject({ name: "Evening note", botId: bot().id });

      rmSync(gate, { force: true });
      const { run } = await api(here(), "POST", `routines/${id}/run`, {});
      await live.until((frame) => frame.kind === "routine.run" && frame.run.id === run.id);
      expect(await api(here(), "POST", `routine-runs/${run.id}/cancel`, {})).toMatchObject({ status: 200, run: { status: "cancelled" } });
      writeFileSync(gate, "");
      expect((await api(here(), "POST", `routine-runs/${run.id}/seen`, {})).status).toBe(200);

      expect((await api(here(), "DELETE", `routines/${id}`)).status).toBe(200);
      await live.until((frame) => frame.kind === "routine.deleted" && frame.routineId === id);
      expect(ids((await api(there(), "GET", "routines")).routines)).not.toContain(id);
      expect((await api(here(), "DELETE", `routines/${mine}`)).status).toBe(200);
    } finally {
      writeFileSync(gate, "");
      live.close();
    }
  }, 60_000);

  it("shows a delivery to a webhook of that bot as it arrives, with the run it started", async () => {
    const live = await openSse(`${here().url}/api/events`);
    try {
      const { webhook, credential } = await api(here(), "POST", "webhooks", { name: "Orders", prompt: "Read it", botId: bot().id });
      const delivered = await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "order-1" }, body: JSON.stringify({ order: 1 }) });
      expect(delivered.status).toBe(202);
      const { runId } = await delivered.json() as { runId: string };
      const { attempt } = await live.until((frame) => frame.kind === "webhook.attempt" && frame.attempt.webhookId === webhook.id && frame.attempt.runId === runId);
      await live.until((frame) => frame.kind === "routine.run" && frame.run.id === runId && frame.run.status === "completed");
      expect(ids((await api(here(), "GET", "webhooks")).attempts)).toContain(attempt.id);
      expect(ids((await api(here(), "GET", "routines")).runs)).toContain(runId);
      await api(here(), "DELETE", `webhooks/${webhook.id}`);
    } finally {
      live.close();
    }
  }, 60_000);

  it("creates and manages a webhook where its bot lives, live on both", async () => {
    const live = await openSse(`${here().url}/api/events`);
    try {
      const made = await api(here(), "POST", "webhooks", { name: "Deploys", prompt: "Read it", botId: bot().id });
      expect(made).toMatchObject({ status: 201, webhook: { botId: bot().id } });
      const id = made.webhook.id as string;
      await live.until((frame) => frame.kind === "webhook" && frame.webhook.id === id);
      expect(ids((await api(here(), "GET", "webhooks")).webhooks)).toContain(id);
      expect(await api(here(), "PATCH", `webhooks/${id}`, { name: "Builds" })).toMatchObject({ status: 200, webhook: { name: "Builds" } });
      expect((await api(here(), "GET", `webhooks/${id}/address`)).credential).toEqual(made.credential);
      expect((await api(here(), "POST", `webhooks/${id}/rotate`, {})).status).toBe(200);
      const signed = await api(here(), "POST", `webhooks/${id}/signing`, { scheme: "standard" });
      expect(signed).toMatchObject({ status: 200, signingSecret: expect.any(String) });
      expect((await api(here(), "DELETE", `webhooks/${id}/signing`)).status).toBe(200);
      const routine = (await api(there(), "POST", "routines", once(bot().id, "Triggered"))).routine;
      expect(await api(here(), "POST", "webhooks", { name: "Trigger", prompt: "Read it", botId: bot().id, routineId: routine.id })).toMatchObject({ status: 201, webhook: { routineId: routine.id } });
      expect((await api(here(), "DELETE", `webhooks/${id}`)).status).toBe(200);
      await live.until((frame) => frame.kind === "webhook.deleted" && frame.webhookId === id);
      expect((await api(here(), "DELETE", `routines/${routine.id}`)).status).toBe(200);
    } finally {
      live.close();
    }
  }, 60_000);
});

describe.each([
  { from: "Home", here: () => home, there: () => laptop, bot: () => laptopBot },
  { from: "the laptop", here: () => laptop, there: () => home, bot: () => homeBot },
])("what a bot on the other device still has to do, seen from $from", ({ here, there, bot }) => {
  it("lists its wait and cancels it, live", async () => {
    const live = await openSse(`${here().url}/api/events`);
    try {
      const token = await turnToken(there(), bot());
      const made = await fetch(`${there().url}/api/internal/waits`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ label: "the report", kind: "file_exists", path: join(gates, "never"), follow_up: "Say so." }),
      });
      expect(made.status).toBe(201);
      await live.until((frame) => frame.kind === "waits");
      const wait = (await api(here(), "GET", "waits")).waits.find((one: { botId: string }) => one.botId === bot().id);
      expect(wait).toMatchObject({ label: "the report" });
      expect((await api(here(), "POST", `waits/${wait.id}/cancel`, {})).status).toBe(200);
      expect((await api(there(), "GET", `waits?onDevice=${there().id}`)).waits).toEqual([]);
    } finally {
      writeFileSync(gate, "");
      live.close();
    }
  }, 60_000);

  it("drops the routine it deletes itself and the follow-up that has fired, live on both", async () => {
    const id = (await api(there(), "POST", "routines", once(bot().id, "Standup"))).routine.id as string;
    await expect.poll(async () => ids((await api(here(), "GET", "routines")).routines), POLL).toContain(id);
    const ready = join(gates, `ready-${bot().id}`);
    const views = await Promise.all([here(), there()].map(async (server) => ({ server, live: await openSse(`${server.url}/api/events`) })));
    try {
      const token = await turnToken(there(), bot());
      const asBot = (path: string, body: unknown) => fetch(`${there().url}/api/internal/${path}`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body),
      });
      expect((await asBot("trigger-requests", { fromBotId: bot().id, fromThreadId: bot().threadId, action: "delete", triggerId: id })).status).toBe(201);
      expect((await asBot("waits", { label: "the export", kind: "file_exists", path: ready, follow_up: "Say so." })).status).toBe(201);
      for (const { server, live } of views) {
        await live.until((frame) => frame.kind === "routine.deleted" && frame.routineId === id);
        expect(ids((await api(server, "GET", "routines")).routines)).not.toContain(id);
        await live.until((frame) => frame.kind === "waits");
        expect((await api(server, "GET", "waits")).waits).toEqual([expect.objectContaining({ botId: bot().id, label: "the export" })]);
      }
      const told = views.map(({ live }) => live.frames.length);
      writeFileSync(ready, "");
      writeFileSync(gate, "");
      for (const [view, { server, live }] of views.entries()) {
        await live.until((frame) => frame.kind === "waits" && live.frames.indexOf(frame) >= told[view]!, 20_000);
        expect((await api(server, "GET", "waits")).waits).toEqual([]);
      }
    } finally {
      writeFileSync(gate, "");
      for (const { live } of views) live.close();
    }
  }, 90_000);

  it("shows its queued message, live and in a fresh list, until it is sent", async () => {
    expect((await api(there(), "PATCH", "config", { threads: { maxConcurrentPerBot: 1 } })).status).toBe(200);
    const [busy, waiting] = [(await api(there(), "POST", `bots/${bot().id}/tasks`, { title: "Busy" })).task, (await api(there(), "POST", `bots/${bot().id}/tasks`, { title: "Waiting" })).task];
    await keepMainThreadOutOfTheQueue(there(), bot());
    const live = await openSse(`${here().url}/api/events`);
    rmSync(gate, { force: true });
    try {
      await api(here(), "POST", `bots/${bot().id}/messages`, { text: "First", threadId: busy.threadId });
      const { queueId } = await api(here(), "POST", `bots/${bot().id}/messages`, { text: "Next", threadId: waiting.threadId });
      await live.until((frame) => frame.kind === "bot.queued" && frame.queues[waiting.threadId]?.[0]?.queueId === queueId);
      expect((await api(here(), "GET", "bots?messages=0")).botQueuedMessages[waiting.threadId]).toEqual([expect.objectContaining({ queueId, text: "Next" })]);
      writeFileSync(gate, "");
      await expect.poll(async () => (await api(here(), "GET", "bots?messages=0")).botQueuedMessages, POLL).toEqual({});
    } finally {
      writeFileSync(gate, "");
      live.close();
    }
  }, 60_000);
});

it("marks the runs on every device seen", async () => {
  const routine = (await api(laptop, "POST", "routines", once(laptopBot.id, "Seen"))).routine;
  writeFileSync(gate, "fail");
  const { run } = await api(laptop, "POST", `routines/${routine.id}/run`, {});
  const row = async () => (await api(laptop, "GET", "routines")).runs.find((one: { id: string }) => one.id === run.id);
  await expect.poll(async () => (await row())?.status, RUN_AND_RETRY).toBe("failed");
  expect((await api(home, "POST", "routine-runs/seen-all", {})).status).toBe(200);
  expect((await row()).seenAt).toBeGreaterThan(0);
  writeFileSync(gate, "");
  expect((await api(laptop, "DELETE", `routines/${routine.id}`)).status).toBe(200);
}, 60_000);

describe("while the other device is offline", () => {
  it("names it, keeps its last known routine, saves nothing, and reads again once it is back", async () => {
    const id = (await api(laptop, "POST", "routines", once(laptopBot.id, "Nightly"))).routine.id as string;
    await expect.poll(async () => ids((await api(home, "GET", "routines")).routines), POLL).toContain(id);
    await laptop.stop();
    const list = await api(home, "GET", "routines");
    expect(ids(list.routines)).toContain(id);
    expect(list.missingDevices).toEqual([{ id: laptop.id, name: "laptop-c" }]);
    const offline = recentlyOfflineError("laptop-c", ", so nothing was changed.");
    expect(await api(home, "POST", "routines", once(laptopBot.id, "Half saved"))).toMatchObject({ status: 503, error: expect.stringMatching(offline) });
    expect(await api(home, "PATCH", `routines/${id}`, { enabled: false })).toMatchObject({ status: 503, error: expect.stringMatching(offline) });
    expect(await api(home, "POST", "routines/unknown-routine/run", {})).toMatchObject({ status: 404, error: expect.stringContaining("laptop-c is offline") });

    const live = await openSse(`${home.url}/api/events`);
    try {
      await laptop.start();
      await live.until((frame) => frame.kind === "automations.stale");
    } finally {
      live.close();
    }
    const back = await api(home, "GET", "routines");
    expect(back.missingDevices).toEqual([]);
    expect(back.routines.filter((one: { botId: string }) => one.botId === laptopBot.id)).toEqual([expect.objectContaining({ id, enabled: true })]);
  }, 90_000);
});
