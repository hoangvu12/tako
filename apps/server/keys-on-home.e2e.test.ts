import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { ApiKeysStatus } from "../../packages/shared/api-keys.ts";
import type { HomeView } from "../../packages/shared/home.ts";
import type { KeptValue } from "../../packages/shared/kept-values.ts";
import type { BotQueuedMessages } from "../../packages/shared/wire.ts";
import { runControlDusk } from "../../scripts/control-dusk.ts";
import { sseText, startFakeOpenAIProvider, type FakeOpenAIProvider } from "./testing/fake-openai-provider.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { openSse } from "./testing/sse.ts";

const SHARED = "fixture-shared-key-aaaa", LAPTOPS = "fixture-laptop-key-bbbb", SERVERS = "fixture-server-key-cccc", PRIVATE = "fixture-private-key-dddd";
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
  .filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).filter((path) => existsSync(path) && readFileSync(path).includes(text));
const inTheOpen = (dataDir: string, sections: object, times: Record<string, number> = {}) => {
  const file = join(dataDir, "config.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), ...sections }));
  writeFileSync(join(dataDir, "settings-sync.json"), JSON.stringify({ seen: Object.fromEntries(Object.entries(times).map(([key, at]) => [key, { digest: "", at }])) }));
};

beforeAll(async () => {
  provider = await startFakeOpenAIProvider(() => ({ stream: sseText("Done with the shared key.") }), [{ id: "fixture-model" }]);
  linked = await launchLinkedServers(["desktop-d", "laptop-c", "server-a"], { env: { DUSK_TEST_CONNECTOR_HOSTS: new URL(provider.origin).host, DUSK_QUOTA_SWITCH: "0" } });
  [home, laptop, server] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  await Promise.all([laptop.stop(), server.stop()]);
  inTheOpen(laptop.dataDir, {
    openaiCompat: { url: `${provider.origin}/v1`, key: SHARED, model: "fixture-model" }, groq: { key: LAPTOPS }, anthropic: { url: PRIVATE_ADDRESS, key: PRIVATE },
  }, { "groq.key": 2_000 });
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
    for (const [device, keys] of [[laptop, [SHARED, LAPTOPS, PRIVATE]], [server, [SERVERS]]] as const) for (const key of keys) expect(filesHolding(device.dataDir, key), key).toEqual([]);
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

  it("leave a key for a private address on the device that reaches it", async () => {
    expect(await config(laptop)).toMatchObject({ anthropic: { configured: true, last4: "dddd" }, apiKeys: { onlyHere: ["anthropic"] } });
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
    const { bot } = await runControlDusk(["new-bot", "--name", "Keyed", "--url", server.url]) as { bot: { id: string; threadId: string } };
    await runControlDusk(["set-model", "--bot", bot.id, "--instance", "openaiCompat", "--model", "fixture-model", "--url", server.url]);
    const send = (text: string) => api(server, `/api/bots/${bot.id}/messages`, { method: "POST", body: { text } });
    const asked = (text: string) => provider.requests.filter(({ body }) => JSON.stringify(body).includes(text)).map(({ headers }) => headers.authorization);
    expect((await send("first-marker")).status).toBeLessThan(300);
    await expect.poll(() => asked("first-marker").length, SOON).toBeGreaterThan(0);
    expect(new Set(asked("first-marker"))).toEqual(new Set([`Bearer ${SHARED}`]));
    await runControlDusk(["wait", "--bot", bot.id, "--timeout", "30", "--url", server.url]);

    await home.stop();
    await expect.poll(async () => (await config(server)).apiKeys, SOON).toMatchObject({ homeOffline: true, onHome: expect.arrayContaining(["openaiCompat"]) });
    expect((await send("second-marker")).body).toMatchObject({ queued: true, reason: "home-offline", why: expect.stringContaining("Home is offline") });
    const dropped = (await send("cancelled-marker")).body as { queueId: string };
    const queues = async () => (await api<{ queuedMessages?: BotQueuedMessages }>(server, "/api/bots?messages=0")).body;
    expect(JSON.stringify(await queues())).toContain("second-marker");
    expect((await api(server, `/api/bots/${bot.id}/queue/${dropped.queueId}?threadId=${bot.threadId}`, { method: "DELETE" })).status).toBeLessThan(300);
    const refused = await api(laptop, "/api/config", { method: "PATCH", body: { groq: { key: "fixture-other-key" } } });
    expect(refused).toMatchObject({ status: 503, body: { error: "Home is offline, so API keys can't be changed until it is back." } });

    await server.stopKeepingTailscaleOnline();
    await server.start();
    expect((await config(server)).apiKeys).toMatchObject({ homeOffline: true, onHome: expect.arrayContaining(["openaiCompat"]) });
    expect(JSON.stringify(await queues())).toContain("second-marker");
    expect(asked("second-marker")).toEqual([]);

    await home.start();
    await expect.poll(() => asked("second-marker").length, { timeout: 40_000 }).toBeGreaterThan(0);
    expect(new Set(asked("second-marker"))).toEqual(new Set([`Bearer ${SHARED}`]));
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
