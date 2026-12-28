import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";

import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { signInAsPerson } from "./testing/your-computer.ts";
import { openSse } from "./testing/sse.ts";

const POLL = { timeout: 20_000, interval: 250 };

let linked: LinkedServers;
let home: LinkedServer;
let laptop: LinkedServer;
let bot: { id: string; threadId: string };

async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<any> {
  const res = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}

async function hearsFrom(listening: LinkedServer, other: LinkedServer): Promise<void> {
  const live = await openSse(`${listening.url}/api/events`);
  try {
    let maxConcurrentPerBot = 3;
    await vi.waitFor(async () => {
      await api(other, "PATCH", "config", { threads: { maxConcurrentPerBot: maxConcurrentPerBot++ } });
      await live.until((frame) => frame.kind === "list.changed" && frame.list === "settings" && frame.relayedFrom === other.id, 1_000);
    }, POLL);
  } finally {
    live.close();
  }
}

beforeAll(async () => {
  linked = await launchLinkedServers(["home-a", "laptop-c"]);
  [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  await api(home, "PUT", "home", { home: home.id });
  bot = (await api(laptop, "POST", "bots", { name: "Scout" })).bot;
  await vi.waitFor(async () => {
    if (!(await api(home, "GET", "bots?messages=0")).bots.some((one: { id: string }) => one.id === bot.id)) throw new Error("Home does not list the laptop's bot yet");
  }, POLL);
  await Promise.all([hearsFrom(home, laptop), hearsFrom(laptop, home)]);
}, 120_000);

afterAll(async () => { await linked?.close(); }, 60_000);

it.each([
  { list: "usage", change: () => api(laptop, "PUT", "usage/caps", { kind: "bot", id: bot.id, usd: 5 }) },
  { list: "contacts", change: () => api(laptop, "POST", "vault/contacts", { name: "Ada", relation: "", emails: ["ada@example.com"], phones: [], addresses: [] }) },
  { list: "to-do", change: () => api(laptop, "POST", "to-do", { name: "Call the bank" }) },
  { list: "check-in", change: () => api(laptop, "POST", "check-in/tell-me", { rule: "tell", text: "Flight changes" }) },
  { list: "computer-permissions", change: async () => api(laptop, "PUT", `computer-use/${laptop.id}`, { may: "always" }, await signInAsPerson(laptop.url)) },
])("tells the pages of both devices when $list changed on one", async ({ list, change }) => {
  const views = await Promise.all([home, laptop].map((server) => openSse(`${server.url}/api/events`)));
  try {
    expect((await change()).status).toBeLessThan(300);
    for (const live of views) await live.until((frame) => frame.kind === "list.changed" && frame.list === list);
  } finally {
    for (const live of views) live.close();
  }
}, 60_000);

it("says another device's settings changed without sending them, so this device keeps its own", async () => {
  const [there, here] = await Promise.all([openSse(`${home.url}/api/events`), openSse(`${laptop.url}/api/events`)]);
  try {
    expect((await api(laptop, "PATCH", "config", { threads: { maxConcurrentPerBot: 2 } })).status).toBe(200);
    await here.until((frame) => frame.kind === "config" && frame.threads?.maxConcurrentPerBot === 2);
    await there.until((frame) => frame.kind === "list.changed" && frame.list === "settings" && frame.relayedFrom === laptop.id);
    expect(there.frames.filter((frame) => frame.kind === "config")).toEqual([]);
  } finally {
    there.close();
    here.close();
  }
}, 60_000);

it("shows a computer held on the other device in a fresh chat list", async () => {
  const live = await openSse(`${home.url}/api/events`);
  try {
    expect((await api(laptop, "POST", `bots/${bot.id}/computer/control`, { action: "take" })).status).toBe(200);
    await live.until((frame) => frame.kind === "computer-control" && frame.botId === bot.id && frame.held === true);
    expect((await api(home, "GET", "bots?messages=0")).computerControl[bot.id]).toMatchObject({ held: true });
  } finally {
    live.close();
  }
}, 60_000);
