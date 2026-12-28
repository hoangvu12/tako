import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";

import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

let linked: LinkedServers, home: LinkedServer, laptop: LinkedServer;

async function ask(server: LinkedServer, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json", origin: server.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}

beforeAll(async () => {
  linked = await launchLinkedServers(["home-a", "laptop-c"]);
  [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  expect((await ask(home, "PUT", "/api/home", { home: home.id })).status).toBe(200);
  await vi.waitFor(async () => expect((await ask(laptop, "GET", "/api/home")).body.home).toBe(home.id), { timeout: 30_000, interval: 250 });
}, 120_000);
afterAll(async () => { await linked?.close(); });

it("is read and switched on the home device, whichever device asks, and says so while that device is off", async () => {
  expect(await ask(laptop, "PATCH", "/api/check-in", { enabled: true, looksPerDay: 1 })).toEqual({ status: 200, body: { enabled: true, looksPerDay: 1 } });
  expect((await ask(home, "GET", "/api/check-in")).body.status).toEqual({ enabled: true, looksPerDay: 1 });
  await ask(home, "PATCH", "/api/check-in", { looksPerDay: 3 });
  expect((await ask(laptop, "GET", "/api/check-in")).body.status).toEqual({ enabled: true, looksPerDay: 3 });
  const mine = { tell: ["Flight changes"], never: [], quiet: null };
  expect(await ask(laptop, "POST", "/api/check-in/tell-me", { rule: "tell", text: "Flight changes" })).toEqual({ status: 200, body: mine });
  expect((await ask(home, "GET", "/api/check-in")).body.tellMe).toEqual(mine);
  const { id } = (await ask(laptop, "POST", "/api/to-do", { name: "Call the bank" })).body;
  expect(await ask(home, "PATCH", `/api/to-do/${id}`, { state: "done" })).toMatchObject({ status: 200, body: { id, state: "done" } });
  expect((await ask(laptop, "GET", "/api/to-do")).body.items).toMatchObject([{ id, name: "Call the bank", state: "done" }]);
  expect((await ask(laptop, "DELETE", `/api/to-do/${id}`)).status).toBe(200);
  expect((await ask(home, "GET", "/api/to-do")).body).toEqual({ items: [] });
  await home.stop();
  await expect.poll(() => ask(laptop, "GET", "/api/check-in"), { timeout: 60_000 }).toEqual({ status: 503, body: { error: "Your home device is offline, and the check-in runs there." } });
}, 120_000);
