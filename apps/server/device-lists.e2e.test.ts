import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";

import type { ChangedList } from "../../packages/shared/list-changes.ts";
import type { DevicesView } from "../../packages/shared/device-link.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { openSse } from "./testing/sse.ts";

const SEVERAL_LOOKS_MS = 10_000;
const COMES = 20_000;

let linked: LinkedServers, home: LinkedServer, laptop: LinkedServer;
let live: Awaited<ReturnType<typeof openSse>>;

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  expect(res.status, `${method} ${path}`).toBeLessThan(300);
  return res.json();
}
const said = (list: ChangedList) => live.frames.filter((frame) => frame.kind === "list.changed" && frame.list === list).length;
const saysAgain = async (list: ChangedList, change: () => Promise<unknown>) => {
  const before = said(list);
  await change();
  await vi.waitFor(() => expect(said(list), list).toBeGreaterThan(before), { timeout: COMES, interval: 50 });
};
const laptopFromHome = async () => ((await api(home, "GET", "devices")) as DevicesView).devices.find(({ id }) => id === laptop.id);

beforeAll(async () => {
  linked = await launchLinkedServers(["home-a", "laptop-c"]);
  [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  await api(home, "PUT", "home", { home: home.id });
  await vi.waitFor(async () => expect(await api(laptop, "GET", "home")).toMatchObject({ home: home.id, reachable: true }), { timeout: COMES, interval: 100 });
  await new Promise((done) => setTimeout(done, SEVERAL_LOOKS_MS / 2));
  live = await openSse(`${home.url}/api/events`);
}, 120_000);
afterAll(async () => { live?.close(); await linked?.close(); }, 60_000);

it("tells the page nothing while no device, no Home and no added computer changed", async () => {
  await new Promise((done) => setTimeout(done, SEVERAL_LOOKS_MS));
  expect([said("devices"), said("home"), said("computers")]).toEqual([0, 0, 0]);
}, 60_000);

it("tells the page when a device is renamed, goes and comes back", async () => {
  await saysAgain("devices", () => api(home, "PATCH", `devices/${laptop.id}`, { name: "Travel" }));
  expect(await laptopFromHome()).toMatchObject({ name: "Travel", online: true });
  await saysAgain("devices", () => laptop.stop());
  expect(await laptopFromHome()).toMatchObject({ online: false });
  await saysAgain("devices", () => laptop.start());
  expect(await laptopFromHome()).toMatchObject({ online: true });
}, 90_000);

it("tells the page when another device adds a computer or takes one away", async () => {
  let id = "";
  const secret = `-----BEGIN OPENSSH PRIVATE KEY-----\n${"a".repeat(64)}\n-----END OPENSSH PRIVATE KEY-----`;
  await saysAgain("computers", async () => { ({ computer: { id } } = await api(laptop, "POST", "computers", { name: "Studio box", address: "box.example.test", secret })); });
  await saysAgain("computers", () => api(laptop, "DELETE", `computers/${id}`));
}, 60_000);

it("tells the page when another device chooses a new Home", async () => {
  await saysAgain("home", async () => {
    const response = await fetch(`${laptop.url}/api/home`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ home: laptop.id }) });
    const { confirm } = await response.json() as { confirm?: string };
    if (response.status === 409) await api(laptop, "PUT", "home", { home: laptop.id, confirm });
  });
  expect(await api(home, "GET", "home")).toMatchObject({ home: laptop.id });
}, 60_000);
