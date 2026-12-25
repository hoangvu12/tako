import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 60_000, interval: 250 };
const homeOutsideBefore = process.env.TAKO_VERIFY_HOME_OUTSIDE;

let linked: LinkedServers;
let deskA: LinkedServer;
let serverA: LinkedServer;

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}/api/${path}`, { method, headers: { [OWN_ONLY_HEADER]: "1", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
const mainBots = async (server: LinkedServer) => ((await api(server, "GET", "bots?messages=0")).body.bots as any[]).filter((bot) => bot.defaultBot);
const asks = async (threadId: string) => ((await api(serverA, "GET", `threads/${threadId}/messages?limit=100`)).body.messages as any[]).filter((message) => message.tool?.name.includes("hasn't moved to desk-a yet")).map((message) => message.tool.name as string);

beforeAll(async () => {
  process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
  linked = await launchLinkedServers(["desk-a", "server-a"]);
  [deskA, serverA] = linked.servers as [LinkedServer, LinkedServer];
}, 120_000);

afterAll(async () => {
  await linked?.close();
  if (homeOutsideBefore === undefined) delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
  else process.env.TAKO_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

it("keeps a main bot that was offline when Home changed where it is until the person has said yes to what it leaves behind", async () => {
  const [old] = await mainBots(serverA);
  expect((await api(serverA, "POST", "webhooks", { name: "Garden sensor", prompt: "Read it.", botId: old.id })).status).toBeLessThan(300);
  await serverA.stop();
  const unread = await api(deskA, "PUT", "home", { home: deskA.id });
  expect(unread).toMatchObject({ status: 409, body: { staysBehind: [{ kind: "unreadList", names: ["server-a"] }], confirm: expect.any(String) } });
  expect((await api(deskA, "GET", "home")).body.home).toBeNull();
  expect((await api(deskA, "PUT", "home", { home: deskA.id, confirm: unread.body.confirm })).status).toBe(200);
  await serverA.start();

  await expect.poll(() => asks(old.threadId), POLL).toEqual([expect.stringContaining("Webhooks (Garden sensor)")]);
  await serverA.stop();
  await serverA.start();
  await expect.poll(async () => (await api(serverA, "GET", "home")).body, POLL).toMatchObject({ home: deskA.id, reachable: true });
  const list = { staysBehind: [{ kind: "webhook", names: ["Garden sensor"] }], moves: null, confirm: expect.any(String) };
  await expect.poll(() => api(deskA, "GET", `home/plan?home=${deskA.id}`), POLL).toEqual({ status: 200, body: list });
  const again = await api(deskA, "PUT", "home", { home: deskA.id });
  expect(again).toMatchObject({ status: 409, body: list });
  expect((await mainBots(serverA)).map((bot) => bot.id)).toEqual([old.id]);
  expect((await api(serverA, "GET", "webhooks")).body.webhooks).toMatchObject([{ name: "Garden sensor", enabled: true }]);
  expect(await asks(old.threadId)).toHaveLength(1);

  expect((await api(deskA, "PUT", "home", { home: deskA.id, confirm: again.body.confirm })).status).toBe(200);
  await expect.poll(() => mainBots(serverA), POLL).toEqual([]);
  expect((await api(deskA, "GET", `home/plan?home=${deskA.id}`)).body).toEqual({ staysBehind: [], moves: null });
}, 180_000);
