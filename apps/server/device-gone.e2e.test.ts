import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { letLinkTimePass } from "./testing/link-clock.ts";
import { launchLinkedServers, recentlyOfflineError, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { openSse } from "./testing/sse.ts";

const POLL = { timeout: 20_000, interval: 250 };
interface Bot { id: string; threadId: string; name: string }

let linked: LinkedServers;
let home: LinkedServer;
let laptop: LinkedServer;
let desk: LinkedServer;
let writer: Bot;
let scout: Bot;
let room: { id: string };
let routine: { id: string };

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}
const listed = async (server: LinkedServer, device: LinkedServer) => (await api(server, "GET", "devices")).devices.find((one: { id: string }) => one.id === device.id);
const chat = async (server: LinkedServer): Promise<{ bots: Array<Bot & { deviceOffline?: boolean; section?: string }>; groups: Array<{ id: string }>; sharedList?: string }> => await api(server, "GET", "bots?messages=0");
const shows = async (server: LinkedServer) => {
  const { bots, groups } = await chat(server);
  return { scout: bots.find((bot) => bot.id === scout.id)?.deviceOffline, room: groups.some((one) => one.id === room.id) };
};
const OFFLINE = { scout: true, room: true };
const GONE = { scout: undefined, room: false };
const goAway = async (server: LinkedServer) => {
  await server.stop();
  server.inTailnet(false);
};

beforeAll(async () => {
  linked = await launchLinkedServers(["home-a", "laptop-c", "desk-d"], { env: { DUSK_TEST_LINK_CLOCK: "1" } });
  [home, laptop, desk] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  await api(home, "PUT", "home", { home: home.id });
  writer = (await api(home, "POST", "bots", { name: "Writer" })).bot;
  scout = (await api(laptop, "POST", "bots", { name: "Scout" })).bot;
  room = (await api(laptop, "POST", "groups", { name: "Field room", memberIds: [scout.id] })).group;
  await api(laptop, "POST", "sidebar-sections", { name: "Field", botIds: [scout.id] });
  routine = (await api(laptop, "POST", "routines", { name: "Later", prompt: "Hi", botId: scout.id, schedule: { type: "once", at: Date.now() + 3_600_000 } })).routine;
  for (const server of [home, desk]) await vi.waitFor(async () => expect(await shows(server)).toEqual({ scout: false, room: true }), POLL);
  for (const server of [home, desk]) await vi.waitFor(async () => expect((await api(server, "GET", "routines")).routines).toHaveLength(1), POLL);
  await api(home, "PUT", "bots/order", { botIds: [scout.id, writer.id] });
}, 120_000);

afterAll(async () => { await linked?.close(); }, 60_000);

describe("a device missing from the tailnet", () => {
  it("is offline, by name, until it has been missing for an hour without a break", async () => {
    await goAway(laptop);
    await Promise.all([home, desk].map((server) => letLinkTimePass(server, 56)));
    for (const server of [home, desk]) {
      expect(await listed(server, laptop)).toMatchObject({ name: "laptop-c", online: false });
      expect(await shows(server)).toEqual(OFFLINE);
    }
    expect(await api(home, "PATCH", `routines/${routine.id}`, { enabled: false })).toMatchObject({ status: 503, error: expect.stringMatching(recentlyOfflineError("laptop-c", ", so nothing was changed.")) });

    laptop.inTailnet(true);
    await Promise.all([home, desk].map((server) => letLinkTimePass(server, 8)));
    laptop.inTailnet(false);
    await Promise.all([home, desk].map((server) => letLinkTimePass(server, 56)));
    for (const server of [home, desk]) expect(await shows(server)).toEqual(OFFLINE);
  }, 90_000);

  it("is not forgotten for the hours this device itself slept", async () => {
    await letLinkTimePass(home, 180, 180);
    await letLinkTimePass(home, 8);
    expect(await listed(home, laptop)).toMatchObject({ name: "laptop-c", online: false });
    expect(await shows(home)).toEqual(OFFLINE);
  }, 60_000);

  it("leaves every list with its bots and rooms after that hour, also after a restart", async () => {
    const live = await openSse(`${desk.url}/api/events`);
    try {
      await letLinkTimePass(home, 64);
      await expect.poll(() => listed(home, laptop), POLL).toBeUndefined();
      await live.until((frame) => frame.kind === "bot.deleted" && frame.botId === scout.id);
      await live.until((frame) => frame.kind === "group.deleted" && frame.groupId === room.id);
    } finally {
      live.close();
    }
    for (const server of [home, desk]) await expect.poll(() => shows(server), POLL).toEqual(GONE);
    await letLinkTimePass(desk, 64);
    await expect.poll(() => listed(desk, laptop), POLL).toBeUndefined();
    expect((await api(desk, "GET", "routines")).routines).toEqual([]);

    await home.stop();
    await home.start();
    expect(await listed(home, laptop)).toBeUndefined();
    await expect.poll(async () => (await chat(home)).sharedList, POLL).toBeNull();
    for (const server of [home, desk]) expect(await shows(server)).toEqual(GONE);
  }, 90_000);

  it("brings everything back when it returns", async () => {
    await laptop.start();
    for (const server of [home, desk]) {
      await expect.poll(() => shows(server), POLL).toEqual({ scout: false, room: true });
      const { bots } = await chat(server);
      expect(bots.find((bot) => bot.id === scout.id)?.section).toBe("Field");
      expect(bots.map((bot) => bot.id).filter((id) => id === scout.id || id === writer.id)).toEqual([scout.id, writer.id]);
      await expect.poll(async () => (await api(server, "GET", "routines")).routines, POLL).toEqual([expect.objectContaining({ id: routine.id, enabled: true })]);
    }
  }, 60_000);
});

it("keeps saying Home is away, however long it is missing, and takes it back when it returns", async () => {
  await goAway(home);
  await letLinkTimePass(desk, 128);
  await vi.waitFor(async () => expect((await chat(desk)).sharedList).toBe("home-unreachable"), POLL);
  expect(await listed(desk, home)).toMatchObject({ name: "home-a", online: false });
  expect(await api(desk, "GET", "home")).toMatchObject({ home: home.id, reachable: false });
  expect(await api(desk, "POST", "saved-secrets", { label: "Key", bots: [writer.id], value: "fixture" })).toMatchObject({ status: 503, error: expect.stringMatching(/^home-a is offline .*It is Home/) });
  await home.start();
  await expect.poll(async () => (await chat(desk)).bots.find((bot) => bot.id === writer.id)?.deviceOffline, POLL).toBe(false);
  expect(await api(desk, "GET", "home")).toMatchObject({ home: home.id });
}, 90_000);
