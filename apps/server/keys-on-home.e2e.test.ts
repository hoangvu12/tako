import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { ApiKeysStatus } from "../../packages/shared/api-keys.ts";
import type { HomeView } from "../../packages/shared/home.ts";
import type { KeptValue } from "../../packages/shared/kept-values.ts";
import type { BotQueuedMessages } from "../../packages/shared/wire.ts";
import { runControlTako } from "../../scripts/control-tako.ts";
import { sseText, startFakeOpenAIProvider, type FakeOpenAIProvider } from "./testing/fake-openai-provider.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { openSse } from "./testing/sse.ts";
import { unlessGone } from "./testing/unless-gone.ts";

const SHARED = "fixture-shared-key-aaaa", LAPTOPS = "fixture-laptop-key-bbbb", SERVERS = "fixture-server-key-cccc", PRIVATE = "fixture-private-key-dddd";
const ADDED = "fixture-added-key-eeee", ADDED_PRIVATE = "fixture-added-private-key-ffff";
const ADDED_ID = "openai-compat-11111111-1111-4111-8111-111111111111", ADDED_PRIVATE_ID = "openai-compat-22222222-2222-4222-8222-222222222222";
const PRIVATE_ADDRESS = "http://192.168.1.20:8317";
const SOON = { timeout: 25_000 };
type Flag = { configured: boolean; last4?: string };
type Config = { groq: Flag; anthropic: Flag; openaiCompat: Flag & { url: string }; apiKeys: ApiKeysStatus };

let provider: FakeOpenAIProvider, linked: LinkedServers, home: LinkedServer, laptop: LinkedServer, server: LinkedServer;

async function api<T = any>(at: { url: string }, path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: T }> {
  const response = await fetch(`${at.url}${path}`, { method: init.method ?? "GET", headers: { "content-type": "application/json" }, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }) });
  return { status: response.status, body: await response.json() as T };
}
const config = async (at: { url: string }) => (await api<Config>(at, "/api/config")).body;
const keptKeys = async (at: LinkedServer) => (await api<{ kept: KeptValue[] }>(at, "/api/kept-values")).body.kept.filter(({ of }) => of === "key");
const filesHolding = (dir: string, text: string): string[] => readdirSync(dir, { withFileTypes: true, recursive: true })
  .filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).filter((path) => unlessGone(() => readFileSync(path))?.includes(text));
const connections = async (at: { url: string }) => (await api<{ instances: Array<{ instanceId: string; displayName: string }> }>(at, "/api/instances")).body.instances
  .filter(({ instanceId }) => instanceId.startsWith("openai-compat-")).map(({ displayName }) => displayName).sort();
const inTheOpen = (dataDir: string, sections: object, times: Record<string, number> = {}, added: object = {}) => {
  const file = join(dataDir, "config.json"), saved = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...saved, ...sections, instances: { ...saved.instances, ...added } }));
  writeFileSync(join(dataDir, "settings-sync.json"), JSON.stringify({ seen: Object.fromEntries(Object.entries(times).map(([key, at]) => [key, { digest: "", at }])) }));
};

beforeAll(async () => {
  provider = await startFakeOpenAIProvider(() => ({ stream: sseText("Done with the shared key.") }), [{ id: "fixture-model" }]);
  linked = await launchLinkedServers(["desktop-d", "laptop-c", "server-a"], { env: { TAKO_TEST_CONNECTOR_HOSTS: new URL(provider.origin).host, TAKO_QUOTA_SWITCH: "0" } });
  [home, laptop, server] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  await Promise.all([laptop.stop(), server.stop()]);
  inTheOpen(laptop.dataDir, {
    openaiCompat: { url: `${provider.origin}/v1`, key: SHARED, model: "fixture-model" }, groq: { key: LAPTOPS }, anthropic: { url: PRIVATE_ADDRESS, key: PRIVATE },
    openai: { key: "fixture-openai-key-hhhh" }, tts: { provider: "openai", voice: "alloy", deepgramKey: "fixture-deepgram-key-iiii" },
  }, { "groq.key": 2_000 }, {
    [ADDED_ID]: { driver: "openai-compat", displayName: "Shared gateway", access: "api", config: { key: ADDED, url: `${provider.origin}/v1`, managedModels: ["fixture-model"] } },
    [ADDED_PRIVATE_ID]: { driver: "openai-compat", displayName: "Laptop gateway", access: "custom", config: { key: ADDED_PRIVATE, url: `${PRIVATE_ADDRESS}/v1` } },
  });
  inTheOpen(server.dataDir, { groq: { key: SERVERS } }, { "groq.key": 1_000 });
  await Promise.all([laptop.start(), server.start()]);
}, 120_000);

afterAll(async () => {
  await linked?.close();
  await provider?.close();
}, 60_000);

describe("API keys kept once, on Home", () => {
  it("are sealed at the first start, before there is a Home, and go on working where they were", async () => {
    expect(await config(laptop)).toMatchObject({ openaiCompat: { configured: true, last4: "aaaa" }, groq: { last4: "bbbb" }, anthropic: { last4: "dddd" } });
    expect(await config(server)).toMatchObject({ groq: { last4: "cccc" } });
    expect(await connections(laptop)).toEqual(["Laptop gateway", "Shared gateway"]);
    for (const [device, keys] of [[laptop, [SHARED, LAPTOPS, PRIVATE, ADDED, ADDED_PRIVATE]], [server, [SERVERS]]] as const) for (const key of keys) expect(filesHolding(device.dataDir, key), key).toEqual([]);
  }, 30_000);

  it("are on every device once Home is chosen, the later of two the one in use and the other offered without showing it", async () => {
    expect((await api<HomeView>(home, "/api/home", { method: "PUT", body: { home: home.id } })).status).toBe(200);
    for (const device of linked.servers) {
      await expect.poll(() => config(device), SOON).toMatchObject({ openaiCompat: { configured: true, last4: "aaaa", url: `${provider.origin}/v1` }, groq: { last4: "bbbb" } });
      await expect.poll(() => keptKeys(device), SOON).toEqual([expect.objectContaining({ entry: "groq", name: "Groq", from: "server-a", at: 1_000 })]);
      expect(JSON.stringify(await keptKeys(device))).not.toMatch(/fixture-|cccc/u);
    }
    for (const device of [laptop, server]) await expect.poll(() => existsSync(join(device.dataDir, "api-keys.json.enc")), SOON).toBe(false);
    expect(existsSync(join(home.dataDir, "api-keys.json.enc"))).toBe(true);
  }, 60_000);

  it("bring along the connections a person added, but not one to a private address", async () => {
    for (const device of [home, server]) await expect.poll(() => connections(device), SOON).toEqual(["Shared gateway"]);
    expect(await connections(laptop)).toEqual(["Laptop gateway", "Shared gateway"]);
  }, 60_000);

  it("add, change and remove a connection on every device", async () => {
    const windows = await Promise.all([server, laptop].map((device) => openSse(`${device.url}/api/events`)));
    const added = await api<{ instanceId: string }>(server, "/api/instances/openai-compat", { method: "POST", body: { displayName: "New gateway", url: `${provider.origin}/v1`, key: "fixture-new-key-gggg" } });
    for (const window of windows) {
      await window.until((frame) => frame.kind === "config");
      window.close();
    }
    expect(added.status).toBe(201);
    await expect.poll(() => connections(laptop), SOON).toEqual(["Laptop gateway", "New gateway", "Shared gateway"]);
    for (const device of linked.servers) expect(filesHolding(device.dataDir, "fixture-new-key-gggg")).toEqual([]);
    expect((await api(laptop, `/api/instances/${added.body.instanceId}`, { method: "DELETE" })).status).toBe(200);
    for (const device of [home, server]) await expect.poll(() => connections(device), SOON).toEqual(["Shared gateway"]);
  }, 60_000);

  it("leave a key for a private address on the device that reaches it", async () => {
    expect(await config(laptop)).toMatchObject({ anthropic: { configured: true, last4: "dddd" }, apiKeys: { onlyHere: ["anthropic", `instances.${ADDED_PRIVATE_ID}`] } });
    for (const device of [home, server]) expect((await config(device)).anthropic.configured).toBe(false);
  }, 30_000);

  it("take the other value back on every device when one says to use it", async () => {
    const [other] = await keptKeys(server);
    expect((await api(server, `/api/kept-values/${other!.id}/use`, { method: "POST" })).status).toBe(200);
    for (const device of linked.servers) {
      await expect.poll(async () => (await config(device)).groq.last4, SOON).toBe("cccc");
      await expect.poll(() => keptKeys(device), SOON).toEqual([]);
    }
  }, 60_000);

  it("change and go everywhere at once, seen by an open window on another device", async () => {
    const window = await openSse(`${server.url}/api/events`);
    try {
      expect((await api(laptop, "/api/config", { method: "PATCH", body: { groq: { key: "" } } })).status).toBe(200);
      await window.until((frame) => frame.kind === "config" && (frame as unknown as Config).groq.configured === false);
    } finally {
      window.close();
    }
    await expect.poll(async () => (await config(home)).groq.configured, SOON).toBe(false);
  }, 60_000);

  it("let a bot on another device answer; while Home is away its message waits, says why, and goes by itself after", async () => {
    const engines = [["openaiCompat", SHARED], [ADDED_ID, ADDED]] as const;
    const bots = await Promise.all(engines.map(async ([instanceId, key]) => {
      const { bot } = await runControlTako(["new-bot", "--name", `Keyed ${key.slice(-4)}`, "--url", server.url]) as { bot: { id: string; threadId: string } };
      await runControlTako(["set-model", "--bot", bot.id, "--instance", instanceId, "--model", "fixture-model", "--url", server.url]);
      return { ...bot, key };
    }));
    const send = (bot: { id: string }, text: string) => api(server, `/api/bots/${bot.id}/messages`, { method: "POST", body: { text } });
    const asked = (text: string) => provider.requests.filter(({ body }) => JSON.stringify(body).includes(text)).map(({ headers }) => headers.authorization);
    const answersTo = async (word: string) => {
      for (const { key } of bots) {
        await expect.poll(() => asked(`${word}-${key}`).length, { timeout: 40_000 }).toBeGreaterThan(0);
        expect(new Set(asked(`${word}-${key}`))).toEqual(new Set([`Bearer ${key}`]));
      }
    };
    for (const bot of bots) expect((await send(bot, `first-${bot.key}`)).status).toBeLessThan(300);
    await answersTo("first");
    for (const { id } of bots) await runControlTako(["wait", "--bot", id, "--timeout", "30", "--url", server.url]);

    await home.stop();
    await expect.poll(async () => (await config(server)).apiKeys, SOON).toMatchObject({ homeOffline: true, onHome: expect.arrayContaining(["openaiCompat"]) });
    for (const bot of bots) expect((await send(bot, `second-${bot.key}`)).body).toMatchObject({ queued: true, reason: "home-offline", why: expect.stringContaining("Home is offline") });
    const dropped = (await send(bots[0]!, "cancelled-marker")).body as { queueId: string };
    const queues = async () => JSON.stringify((await api<{ queuedMessages?: BotQueuedMessages }>(server, "/api/bots?messages=0")).body);
    for (const { key } of bots) expect(await queues()).toContain(`second-${key}`);
    expect((await api(server, `/api/bots/${bots[0]!.id}/queue/${dropped.queueId}?threadId=${bots[0]!.threadId}`, { method: "DELETE" })).status).toBeLessThan(300);
    const away = { status: 503, body: { error: "Home is offline, so API keys can't be changed until it is back." } };
    expect(await api(laptop, "/api/config", { method: "PATCH", body: { groq: { key: "fixture-other-key" } } })).toMatchObject(away);
    expect(await api(laptop, "/api/instances/openai-compat", { method: "POST", body: { displayName: "Too soon", url: `${provider.origin}/v1`, key: "fixture-other-key" } })).toMatchObject(away);

    await server.stopKeepingTailscaleOnline();
    await server.start();
    expect((await config(server)).apiKeys).toMatchObject({ homeOffline: true, onHome: expect.arrayContaining(["openaiCompat"]) });
    expect(await connections(server)).toEqual(["Shared gateway"]);
    const needsHome = { status: 409, body: { error: "Home is offline and has the API key for this. Try again when it's back." } };
    expect(await api(server, "/api/tts/speak", { method: "POST", body: { text: "Hello" } })).toMatchObject(needsHome);
    expect(await api(server, "/api/voice/call/start", { method: "POST", body: { botId: bots[0]!.id, threadId: bots[0]!.threadId, client: "web" } })).toMatchObject({ status: 503, body: { trouble: "key-away" } });
    for (const { key } of bots) {
      expect(await queues()).toContain(`second-${key}`);
      expect(asked(`second-${key}`)).toEqual([]);
    }

    await home.start();
    await answersTo("second");
    expect(asked("cancelled-marker")).toEqual([]);
  }, 180_000);
});

it("a damaged key file is left as it is, and a key in config.json stays there and in use", async () => {
  const one = await launchRestartableServer();
  try {
    await one.stop();
    writeFileSync(join(one.dataDir, "api-keys.json.enc"), "damaged");
    inTheOpen(one.dataDir, { groq: { key: LAPTOPS } });
    await one.start();
    expect(await config(one)).toMatchObject({ groq: { configured: true, last4: "bbbb" } });
    expect(JSON.parse(readFileSync(join(one.dataDir, "config.json"), "utf8")).groq.key).toBe(LAPTOPS);
    expect(readFileSync(join(one.dataDir, "api-keys.json.enc"), "utf8")).toBe("damaged");
  } finally {
    await one.close();
  }
}, 60_000);
