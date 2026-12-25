import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { letLinkTimePass } from "./testing/link-clock.ts";
import { launchLinkedServers, OWNER_USER, STRANGER_USER, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import type { LinkWire } from "./testing/link-wire.ts";

const POLL = { timeout: 20_000, interval: 100 };
const LONGER_THAN_EVERY_RETRY_MS = 7_000;
const SOONER_THAN_A_POLL_ENDS_BY_ITSELF_MS = 5_000;
interface Bot { id: string; threadId: string; name: string }

let linked: LinkedServers;
let home: LinkedServer;
let laptop: LinkedServer;
let toHome: LinkWire;
let toLaptop: LinkWire;
let writer: Bot;
let scout: Bot;

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}
const once = (bot: Bot, name: string) => ({ name, prompt: "Hi", botId: bot.id, schedule: { type: "once", at: Date.now() + 3_600_000 } });
const routineNames = async (server: LinkedServer) => (await api(server, "GET", "routines")).routines.map((one: { name: string }) => one.name);
const listed = async (server: LinkedServer, device: LinkedServer) => (await api(server, "GET", "devices")).devices.find((one: { id: string }) => one.id === device.id);
const botNames = async (server: LinkedServer) => new Map<string, string>((await api(server, "GET", "bots?messages=0")).bots.map((bot: Bot) => [bot.id, bot.name]));
const pollsBothWays = () => [toHome, toLaptop].map((wire) => wire.passed.some(({ route }) => route === "app-events") && wire.open() > 0);

const MINUTES_PER_READ = 4;
const readsItsListAgain = (server: LinkedServer) => letLinkTimePass(server, 2 * MINUTES_PER_READ, MINUTES_PER_READ);

async function nothingPasses(): Promise<void> {
  await Promise.all([home, laptop].map(readsItsListAgain));
  await expect.poll(async () => [(await listed(home, laptop))?.online ?? false, (await listed(laptop, home))?.online ?? false], POLL).toEqual([false, false]);
  await expect.poll(() => [toHome.open(), toLaptop.open()], POLL).toEqual([0, 0]);
  toHome.passed.length = toLaptop.passed.length = 0;
  await new Promise((resolve) => setTimeout(resolve, LONGER_THAN_EVERY_RETRY_MS));
  expect([toHome.passed, toLaptop.passed]).toEqual([[], []]);
}

beforeAll(async () => {
  linked = await launchLinkedServers(["home-a", "laptop-c"], { wires: true, env: { TAKO_TEST_LINK_CLOCK: "1", TAKO_TEST_TAILNET_IN_PROCESS: "0" } });
  [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  [toHome, toLaptop] = linked.wires as [LinkWire, LinkWire];
  await api(home, "PUT", "home", { home: home.id });
  writer = (await api(home, "POST", "bots", { name: "Writer" })).bot;
  scout = (await api(laptop, "POST", "bots", { name: "Scout" })).bot;
  await vi.waitFor(async () => {
    expect((await botNames(home)).has(scout.id) && (await botNames(laptop)).has(writer.id)).toBe(true);
    expect(pollsBothWays()).toEqual([true, true]);
  }, POLL);
}, 120_000);

afterAll(async () => { await linked?.close(); }, 60_000);

describe("Home signed in to another Tailscale account", () => {
  it("gets and sends nothing, open polls included, and stays listed as away", async () => {
    home.signInToTailscale(STRANGER_USER);
    await nothingPasses();
    expect(await listed(laptop, home)).toMatchObject({ name: "home-a", online: false });
    expect(await api(laptop, "GET", "home")).toMatchObject({ home: home.id, reachable: false });
    expect(await listed(home, laptop)).toBeUndefined();
    expect((await api(laptop, "POST", "routines", once(scout, "Written on the laptop meanwhile"))).status).toBe(201);
    expect((await api(home, "POST", "routines", once(writer, "Written on Home meanwhile"))).status).toBe(201);
    expect(await api(laptop, "PATCH", `bots/${writer.id}`, { name: "Taken over" })).toMatchObject({ status: 503, error: expect.stringMatching(/^home-a is offline/) });
  }, 60_000);

  it("still gets nothing once it is no longer in the Tailscale list", async () => {
    home.inTailnet(false);
    await nothingPasses();
    await letLinkTimePass(laptop, 64);
    await nothingPasses();
    expect(await listed(laptop, home)).toMatchObject({ name: "home-a", online: false });
  }, 60_000);

  it("picks up where it left off when it is back under the owner's account, with everything written meanwhile", async () => {
    expect((await api(laptop, "PATCH", `bots/${scout.id}`, { name: "Scout renamed" })).status).toBe(200);
    expect((await api(home, "PATCH", `bots/${writer.id}`, { name: "Writer renamed" })).status).toBe(200);
    home.signInToTailscale(OWNER_USER);
    home.inTailnet(true);
    for (const server of [home, laptop]) {
      await expect.poll(() => routineNames(server), POLL).toEqual(expect.arrayContaining(["Written on the laptop meanwhile", "Written on Home meanwhile"]));
      await expect.poll(async () => { const names = await botNames(server); return [names.get(writer.id), names.get(scout.id)]; }, POLL).toEqual(["Writer renamed", "Scout renamed"]);
    }
    await expect.poll(async () => (await api(laptop, "GET", "home")).reachable, POLL).toBe(true);
    await expect.poll(pollsBothWays, POLL).toEqual([true, true]);
  }, 60_000);
});

describe("a device that is not Home", () => {
  it("loses its open polls both ways when it signs in to another account", async () => {
    laptop.signInToTailscale(STRANGER_USER);
    await nothingPasses();
    laptop.signInToTailscale(OWNER_USER);
    await expect.poll(() => routineNames(home), POLL).toContain("Written on the laptop meanwhile");
    await expect.poll(pollsBothWays, POLL).toEqual([true, true]);
  }, 60_000);

  it("is sent nothing, open polls included, once it is not in the Tailscale list, before and after the hour", async () => {
    laptop.inTailnet(false);
    await readsItsListAgain(home);
    await expect.poll(() => toLaptop.open(), { ...POLL, timeout: SOONER_THAN_A_POLL_ENDS_BY_ITSELF_MS }).toBe(0);
    toLaptop.passed.length = 0;
    await letLinkTimePass(home, 64);
    await expect.poll(() => listed(home, laptop), POLL).toBeUndefined();
    expect(toLaptop.passed).toEqual([]);
    laptop.inTailnet(true);
    await expect.poll(() => routineNames(home), POLL).toContain("Written on the laptop meanwhile");
  }, 60_000);
});
