import { readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { openSse } from "./testing/sse.ts";

const POLL = { timeout: 20_000, interval: 100 };
const SOUL = "Always sign off as the night ranger 7c2e.";
const DESCRIPTION = "Keeps the ledger of night patrols 91fa.";
const homeOutsideBefore = process.env.DUSK_VERIFY_HOME_OUTSIDE;

let linked: LinkedServers;
let desktopD: LinkedServer;
let laptopC: LinkedServer;
let serverA: LinkedServer;

type Listed = { id: string; name: string; deviceOffline?: boolean; tasks?: Array<{ threadId: string; title: string }> };
type Chat = { bots: Listed[]; sharedList?: string | null };

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const chat = async (server: LinkedServer): Promise<Chat> => (await api(server, "GET", "/api/bots?messages=0")).body;
const listed = async (server: LinkedServer, id: string) => (await chat(server)).bots.find((bot) => bot.id === id);
const newBot = async (server: LinkedServer, name: string): Promise<{ id: string; threadId: string }> => (await api(server, "POST", "/api/bots", { name })).body.bot;

function linkCall(from: LinkedServer, to: LinkedServer, route: string, input: unknown): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(input);
    const req = request({ host: to.address, port: linked.linkPort, path: `/link/${route}`, method: "POST", localAddress: from.address,
      headers: { "content-type": "application/json", "x-dusk-device": from.id } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }));
    });
    req.on("error", reject);
    req.end(data);
  });
}

beforeAll(async () => {
  process.env.DUSK_VERIFY_HOME_OUTSIDE = "1";
  linked = await launchLinkedServers(["desktop-d", "laptop-c", "server-a"], { wires: true });
  [desktopD, laptopC, serverA] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  expect((await api(desktopD, "PUT", "/api/home", { home: serverA.id })).status).toBe(200);
  for (const server of [desktopD, laptopC]) {
    await vi.waitFor(async () => { if ((await chat(server)).sharedList !== null) throw new Error(`${server.host} does not read the Index on the chosen Home yet`); }, { timeout: 3_000, interval: 100 });
  }
  await vi.waitFor(async () => {
    const lists = await Promise.all(linked.servers.map(async (server) => (await chat(server)).bots.map((bot) => bot.id)));
    if (lists.flat().length !== lists.length || new Set(lists.flat()).size !== 1) throw new Error("the other devices' main bots have not joined Home's yet");
  }, POLL);
}, 120_000);

afterAll(async () => {
  await linked?.close();
  if (homeOutsideBefore === undefined) delete process.env.DUSK_VERIFY_HOME_OUTSIDE;
  else process.env.DUSK_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

describe("the Index on Home", () => {
  let scout: { id: string; threadId: string };

  it("lists a bot created on another Device within a second, read from Home", async () => {
    scout = await newBot(laptopC, "Scout");
    const created = Date.now();
    await expect.poll(() => listed(desktopD, scout.id), { timeout: 1_000, interval: 50 }).toMatchObject({ name: "Scout", deviceOffline: false });
    expect(Date.now() - created).toBeLessThan(1_000);
    expect((await chat(desktopD)).sharedList).toBeNull();
  });

  it("sends a rename made on one Device to the bot's Owner, and every Device and Home show it, with no copy of its soul on Home", async () => {
    expect((await api(desktopD, "PATCH", `/api/bots/${scout.id}`, { name: "Ranger", soul: SOUL })).status).toBe(200);
    for (const server of [laptopC, serverA, desktopD]) await expect.poll(async () => (await listed(server, scout.id))?.name, POLL).toBe("Ranger");
    expect(readFileSync(join(serverA.dataDir, "index.json"), "utf8")).toContain("Ranger");
    expect(readFileSync(join(serverA.dataDir, "index.json"), "utf8")).not.toContain(SOUL);
  });

  it("refuses a Device writing a row for something another Device owns", async () => {
    const theirs = { id: scout.id, owner: laptopC.id, name: "Hijacked" };
    const refused = await linkCall(desktopD, serverA, "index-write", { device: { name: "desktop-d", alwaysOn: false }, bots: [theirs], threads: [] });
    expect(refused.status).toBe(403);
    const read = await linkCall(desktopD, serverA, "index-read", { after: 0, waitMs: 0 });
    expect(read.body.bots.filter((row: { id: string }) => row.id === scout.id)).toEqual([expect.objectContaining({ name: "Ranger", owner: laptopC.id })]);
  });

  it("keeps a bot's description and settings off Home, and reads them from the bot's Owner", async () => {
    expect((await api(desktopD, "PATCH", `/api/bots/${scout.id}`, { description: DESCRIPTION, approvalMode: "edits", voiceNotes: false })).status).toBe(200);
    const made = await api(laptopC, "POST", `/api/bots/${scout.id}/tasks`, { title: "Ledger", select: false });
    await expect.poll(async () => (await listed(desktopD, scout.id))?.tasks?.some((task) => task.threadId === made.body.task.threadId), POLL).toBe(true);

    const onHome = readFileSync(join(serverA.dataDir, "index.json"), "utf8");
    expect(onHome).toContain("Ledger");
    expect(onHome).not.toContain(DESCRIPTION);
    const row = (await linkCall(desktopD, serverA, "index-read", { after: 0, waitMs: 0 })).body.bots.find((one: { id: string }) => one.id === scout.id);
    expect(row).toMatchObject({ name: "Ranger", owner: laptopC.id });
    for (const setting of ["description", "soul", "approvalMode", "voiceNotes", "playbooks"]) expect(row, setting).not.toHaveProperty(setting);
    for (const task of row.tasks) for (const setting of ["approvalMode", "modelSelection", "alwaysAllow", "usage"]) expect(task, setting).not.toHaveProperty(setting);

    expect(await listed(desktopD, scout.id)).not.toHaveProperty("description");
    const opened = await api(desktopD, "GET", `/api/bots/${scout.id}`);
    expect(opened.status).toBe(200);
    expect(opened.body.bot).toMatchObject({ id: scout.id, name: "Ranger", description: DESCRIPTION, approvalMode: "edits", voiceNotes: false });
  });

  it("keeps a stopped Device's bots and threads listed, marked offline, with their last title", async () => {
    const made = await api(laptopC, "POST", `/api/bots/${scout.id}/tasks`, { title: "Draft notes", select: false });
    expect(made.status).toBe(201);
    const threadId = made.body.task.threadId as string;
    await expect.poll(async () => (await listed(desktopD, scout.id))?.tasks?.find((task) => task.threadId === threadId)?.title, POLL).toBe("Draft notes");

    await laptopC.stop();
    try {
      await expect.poll(async () => (await listed(desktopD, scout.id))?.deviceOffline, POLL).toBe(true);
      const kept = await listed(desktopD, scout.id);
      expect(kept).toMatchObject({ name: "Ranger" });
      expect(kept?.tasks?.find((task) => task.threadId === threadId)?.title).toBe("Draft notes");
      expect((await listed(serverA, scout.id))?.deviceOffline).toBe(true);
    } finally {
      await laptopC.start();
    }
    await expect.poll(async () => (await listed(desktopD, scout.id))?.deviceOffline, POLL).toBe(false);
  }, 120_000);

  it("reads the bot order from Home, so a reorder on one Device shows on another at once", async () => {
    const own = await newBot(desktopD, "Writer");
    await expect.poll(() => listed(laptopC, own.id), POLL).toBeTruthy();
    const placed = await api(desktopD, "PUT", "/api/bots/order", { botIds: [scout.id, own.id] });
    expect(placed.status).toBe(200);
    const shownOn = async (server: LinkedServer) => (await chat(server)).bots.map((bot) => bot.id).filter((id) => id === scout.id || id === own.id);
    await expect.poll(() => shownOn(laptopC), { timeout: 1_000, interval: 50 }).toEqual([scout.id, own.id]);

    expect((await api(laptopC, "PUT", "/api/bots/order", { botIds: [own.id, scout.id] })).status).toBe(200);
    await expect.poll(() => shownOn(desktopD), { timeout: 1_000, interval: 50 }).toEqual([own.id, scout.id]);
  }, 60_000);

  it("with Home stopped, keeps every bot listed and working, says the list may be out of date, and refuses a new order", async () => {
    const own = (await chat(desktopD)).bots.find((bot) => bot.name === "Writer")!;
    const live = await openSse(`${desktopD.url}/api/events`);
    await serverA.stop();
    try {
      await live.until((frame) => frame.kind === "sharedList" && frame.gap === "home-unreachable", 20_000);
      expect((await chat(desktopD)).sharedList).toBe("home-unreachable");
      expect(await listed(desktopD, own.id)).toBeTruthy();
      expect(await listed(desktopD, scout.id)).toMatchObject({ name: "Ranger", deviceOffline: false });
      expect((await api(desktopD, "PUT", "/api/bots/order", { botIds: [own.id] })).status).toBe(503);

      const { threadId } = (await listed(desktopD, own.id)) as Listed & { threadId: string };
      expect((await api(desktopD, "POST", `/api/bots/${own.id}/messages`, { text: "Hello", threadId })).status).toBeLessThan(300);
      await expect.poll(async () => ((await api(desktopD, "GET", `/api/threads/${threadId}/messages?limit=50`)).body.messages as Array<{ role: string; kind: string }>)
        .some((message) => message.role === "bot" && message.kind === "text"), { timeout: 30_000 }).toBe(true);
      expect((await api(desktopD, "POST", `/api/bots/${scout.id}/messages`, { text: "Hello over there", threadId: scout.threadId })).status).toBeLessThan(300);
      await live.until((frame) => frame.kind === "message" && frame.threadId === scout.threadId && frame.relayedFrom === laptopC.id && frame.message.role === "bot" && frame.message.kind === "text", 30_000);

      await desktopD.stop();
      await desktopD.start();
      expect((await chat(desktopD)).bots.map((bot) => bot.id)).toContain(own.id);
      expect(await listed(desktopD, scout.id)).toBeUndefined();
    } finally {
      live.close();
      await serverA.start();
    }
    expect(live.frames.filter((frame) => frame.kind === "bot.deleted")).toEqual([]);
    await expect.poll(async () => (await chat(desktopD)).sharedList, POLL).toBeNull();
    await expect.poll(() => listed(desktopD, scout.id), POLL).toMatchObject({ name: "Ranger" });
  }, 120_000);

  it("on a Device chosen as Home, lists the rows written since it was chosen and the bots of a Device that has not written there yet, not ones left from an earlier time it held the Index", async () => {
    await laptopC.stop();
    writeFileSync(join(laptopC.dataDir, "index.json"), JSON.stringify({
      devices: { "gone-device": { id: "gone-device", name: "Gone", alwaysOn: false } },
      owned: { "gone-device": { bots: [{ id: "left-over", owner: "gone-device", name: "Left over" }], threads: [], at: 1 } },
    }));
    await laptopC.start();
    const late = await newBot(serverA, "Late to tell");
    await expect.poll(() => listed(desktopD, late.id), POLL).toBeTruthy();
    const live = await openSse(`${desktopD.url}/api/events`);
    const letServerTell = linked.wires[1]!.hold(({ route, from }) => route === "index-write" && from === serverA.address);
    expect((await api(desktopD, "PUT", "/api/home", { home: laptopC.id })).status).toBe(200);

    for (const [maker, reader] of [[desktopD, laptopC], [laptopC, desktopD]] as const) {
      const made = await newBot(maker, `Made on ${maker.host}`);
      await expect.poll(() => listed(reader, made.id), POLL).toMatchObject({ name: `Made on ${maker.host}` });
      expect(await listed(reader, "left-over"), reader.host).toBeUndefined();
    }
    expect(await listed(desktopD, late.id)).toMatchObject({ name: "Late to tell", deviceOffline: false });
    letServerTell();
    await expect.poll(() => listed(laptopC, late.id), POLL).toBeTruthy();
    expect((await api(serverA, "DELETE", `/api/bots/${late.id}`)).status).toBe(200);
    await expect.poll(() => listed(desktopD, late.id), POLL).toBeUndefined();
    live.close();
    expect(live.frames.filter((frame) => frame.kind === "bot.deleted" && frame.botId === scout.id)).toEqual([]);
  }, 120_000);
});
