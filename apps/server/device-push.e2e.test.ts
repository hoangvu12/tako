import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import type { MobilePairingResponse, MobileRedeemResponse } from "../../packages/shared/mobile-link.ts";
import { NOTIFY_GRACE_MS } from "../../packages/shared/notification.ts";
import type { LinkRequest } from "./testing/link-wire.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { openSse } from "./testing/sse.ts";
import { startFakeFcm } from "./testing/fake-fcm.ts";

const POLL = { timeout: 30_000, interval: 250 };
const FULL = "phone-full-0123456789";
const CLIENT_ONLY = "phone-client-0123456789";
const ON_BOTH = "phone-both-0123456789";
const SLOWER_THAN_AN_UNCHANGED_LIST_IS_WAITED_FOR_MS = 600;

let fcm: Awaited<ReturnType<typeof startFakeFcm>>;
let linked: LinkedServers;
let serverA: LinkedServer;
let serverB: LinkedServer;

async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<any> {
  const res = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}

async function phone(server: LinkedServer, token: string, scopes: string[]): Promise<void> {
  const pairing = await api(server, "POST", "/api/mobile/pairing", { scopes, companion: [{ url: "http://192.168.1.4:8810", kind: "lan", priority: 30 }] }) as MobilePairingResponse & { status: number };
  expect(pairing.status).toBe(200);
  const redeemed = await api(server, "POST", "/api/mobile/redeem", { secret: pairing.payload.grant.secret, attemptId: `${token}-${server.host}`, device: { name: token, platform: "android" } }) as MobileRedeemResponse;
  const registered = await api(server, "PUT", "/api/mobile/push", { service: "fcm", token, draws: true }, { authorization: `Bearer ${redeemed.token}` });
  expect(registered).toMatchObject({ status: 200, delivering: true });
}

const pushesTo = (token: string, kind: string, id: string) =>
  fcm.pushes.filter((one) => one.token === token && one.data.kind === kind && (one.data.id === id || one.data.ids?.split(",").includes(id))).length;

beforeAll(async () => {
  fcm = await startFakeFcm();
  linked = await launchLinkedServers(["server-a", "server-b"], { env: fcm.env, wires: true });
  [serverA, serverB] = linked.servers as [LinkedServer, LinkedServer];
  expect((await api(serverA, "PUT", "/api/home", { home: serverA.id })).status).toBe(200);
  await phone(serverA, FULL, ["admin", "client"]);
  await phone(serverA, CLIENT_ONLY, ["client"]);
  await phone(serverA, ON_BOTH, ["admin", "client"]);
  await phone(serverB, ON_BOTH, ["admin", "client"]);
}, 180_000);

afterAll(async () => {
  await linked?.close();
  fcm?.close();
}, 60_000);

it("pushes a bot's notification on server B to server A's Full access phones once each, lists it on A also when B answers slowly, and reading it on A reads it on B and clears it on every phone", async () => {
  const { id: botId } = (await runControlTako(["new-bot", "--name", "Scout", "--url", serverB.url]) as { bot: { id: string } }).bot;
  const listedOnA = async () => ((await api(serverA, "GET", "/api/bots?messages=0")).bots as Array<{ id: string; threadId: string }>).find((one) => one.id === botId);
  await vi.waitFor(async () => { if (!await listedOnA()) throw new Error("server A does not list server B's bot yet"); }, POLL);
  const { threadId } = (await listedOnA())!;

  const toB = linked.wires[1]!;
  const asksForTheList = ({ route, path }: LinkRequest) => route === "app-request" && path === "/api/notifications";
  const answerAtFullSpeed = toB.slowDown(asksForTheList, SLOWER_THAN_AN_UNCHANGED_LIST_IS_WAITED_FOR_MS);
  const live = await openSse(`${serverA.url}/api/events`);
  try {
    expect(await api(serverA, "GET", "/api/notifications")).toMatchObject({ notifications: [], missingDevices: [{ id: serverB.id }] });
    await expect.poll(() => toB.passed.filter(asksForTheList).every(({ ended }) => ended), POLL).toBe(true);
    const { id, kind } = await vi.waitFor(async () => {
      expect((await api(serverB, "POST", `/api/bots/${botId}/messages`, { text: "How did it go?", threadId })).status).toBeLessThan(300);
      const frame = await live.until((one) => one.kind === "notify" && one.notification?.botId === botId && one.relayedFrom === serverB.id, 15_000);
      return frame.notification as { id: string; kind: string };
    }, { timeout: 90_000, interval: 0 });

    await expect.poll(() => pushesTo(FULL, kind, id), POLL).toBe(1);
    await expect.poll(() => pushesTo(ON_BOTH, kind, id), POLL).toBe(1);
    expect(((await api(serverA, "GET", "/api/notifications")).notifications as Array<{ id: string }>).map((one) => one.id)).toContain(id);
    answerAtFullSpeed();

    const earlier = ((await api(serverB, "GET", "/api/notifications")).notifications as Array<{ id: string; threadId: string; read: boolean }>)
      .filter((one) => one.threadId === threadId && one.id !== id && !one.read);
    for (const one of earlier) expect((await api(serverB, "POST", `/api/notifications/${one.id}/read`)).status).toBe(200);
    expect((await api(serverA, "POST", `/api/notifications/${id}/read`)).status).toBe(200);
    await expect.poll(async () => ((await api(serverB, "GET", "/api/notifications")).notifications as Array<{ id: string; read: boolean }>).find((one) => one.id === id)?.read, POLL).toBe(true);
    await expect.poll(() => pushesTo(FULL, "read", id), POLL).toBe(1);
    await expect.poll(() => pushesTo(ON_BOTH, "read", id), POLL).toBeGreaterThan(0);

    expect(pushesTo(ON_BOTH, kind, id)).toBe(1);
    expect(fcm.pushes.filter((one) => one.token === CLIENT_ONLY)).toEqual([]);
  } finally {
    answerAtFullSpeed();
    live.close();
  }
}, 180_000);

async function botOnB(name: string): Promise<{ id: string; threadId: string }> {
  const { id } = (await runControlTako(["new-bot", "--name", name, "--url", serverB.url]) as { bot: { id: string } }).bot;
  return ((await api(serverB, "GET", "/api/bots?messages=0")).bots as Array<{ id: string; threadId: string }>).find((one) => one.id === id)!;
}

async function notifiedByB(bot: { id: string; threadId: string }): Promise<{ id: string; kind: string }> {
  expect((await api(serverB, "POST", `/api/bots/${bot.id}/messages`, { text: "How did it go?", threadId: bot.threadId })).status).toBeLessThan(300);
  return vi.waitFor(async () => {
    const found = ((await api(serverB, "GET", "/api/notifications")).notifications as Array<{ id: string; kind: string; botId: string }>).find((one) => one.botId === bot.id);
    if (!found) throw new Error("server B has not notified yet");
    return found;
  }, POLL);
}

const pushesOf = ({ id, kind }: { id: string; kind: string }) => [FULL, ON_BOTH, CLIENT_ONLY].map((token) => pushesTo(token, kind, id));
const pushedByNow = () => new Promise((resolve) => setTimeout(resolve, 2 * NOTIFY_GRACE_MS));

it("pushes what server B sent while server A could not hear it or was off, once each, when server A hears it again", async () => {
  const unheardBot = await botOnB("Unheard");
  const whileOffBot = await botOnB("While off");
  const isListening = ({ route }: LinkRequest) => route === "app-events";
  const toB = linked.wires[1]!;
  const release = toB.answerInstead(isListening, { status: 503, error: "Not now." });
  try {
    toB.passed.length = 0;
    await expect.poll(() => toB.passed.some((sent) => isListening(sent) && sent.ended), POLL).toBe(true);
    const unheard = await notifiedByB(unheardBot);
    await expect.poll(() => pushesOf(unheard), POLL).toEqual([0, 1, 0]);
    release();
    await expect.poll(() => pushesOf(unheard), POLL).toEqual([1, 1, 0]);

    await serverA.stop();
    const whileOff = await notifiedByB(whileOffBot);
    await serverA.start();
    await expect.poll(() => pushesOf(whileOff), POLL).toEqual([1, 1, 0]);
    await pushedByNow();
    expect([pushesOf(unheard), pushesOf(whileOff)]).toEqual([[1, 1, 0], [1, 1, 0]]);
  } finally {
    release();
  }
}, 180_000);
