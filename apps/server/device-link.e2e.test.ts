// Linux and Windows route all of 127.0.0.0/8 to loopback, so each Device takes its own 127.0.0.x address on one link port.
import { request } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { DevicesView, WireDevice } from "../../packages/shared/device-link.ts";
import { OFFLINE_WITHIN_MS } from "./device-link/link.ts";
import { launchLinkedServers, OFF_TAILNET_ADDRESS, recentlyOfflineError, STRANGER_ADDRESS, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

let linked: LinkedServers;
let desktopD: LinkedServer;
let serverA: LinkedServer;
const { platform } = process;
const lastSeenAt = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);

function linkCall(to: string, from: string, path: string, method = "POST", { headers = {}, body = {} }: { headers?: Record<string, string>; body?: object } = {}): Promise<{ status: number; body: any }> {
  const caller = linked.servers.find((server) => server.address === from)?.id ?? "no-linked-device";
  return new Promise((resolve, reject) => {
    const req = request({ host: to, port: linked.linkPort, path, method, localAddress: from, headers: { "content-type": "application/json", "x-tako-device": caller, ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "null") }));
    });
    req.on("error", reject);
    req.end(method === "POST" ? JSON.stringify(body) : undefined);
  });
}

const view = async (server: LinkedServer): Promise<DevicesView> => (await fetch(`${server.url}/api/devices`)).json() as Promise<DevicesView>;
const self = async (server: LinkedServer): Promise<WireDevice> => (await view(server)).devices.find((device) => device.self)!;
const other = async (server: LinkedServer): Promise<WireDevice | undefined> => (await view(server)).devices.find((device) => !device.self);

async function within<T>(ms: number, read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (done(value) || Date.now() > deadline) return value;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

async function patch(server: LinkedServer, id: string, body: unknown) {
  const response = await fetch(`${server.url}/api/devices/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() as any };
}

beforeAll(async () => {
  linked = await launchLinkedServers(["desktop-d", "server-a"], { env: { TAKO_TEST_TAILNET_IN_PROCESS: "0" } });
  [desktopD, serverA] = linked.servers as [LinkedServer, LinkedServer];
}, 120_000);

afterAll(async () => { await linked?.close(); }, 60_000);

describe("device link", () => {
  it("each server lists the other, named after its Tailscale host and Always on as a headless server", async () => {
    expect(await view(desktopD)).toEqual({ tailnet: true, devices: [
      { id: desktopD.id, name: "desktop-d", platform, online: true, alwaysOn: true, self: true },
      { id: serverA.id, name: "server-a", platform, online: true, alwaysOn: true, lastSeenAt, self: false },
    ] });
    expect(await other(serverA)).toEqual({ id: desktopD.id, name: "desktop-d", platform, online: true, alwaysOn: true, lastSeenAt, self: false });
  });

  it("answers a link call only from the owner's own tailnet identity, and serves no app API on the tailnet", async () => {
    expect((await linkCall(serverA.address, STRANGER_ADDRESS, "/link/identity")).status).toBe(403);
    expect((await linkCall(serverA.address, OFF_TAILNET_ADDRESS, "/link/identity")).status).toBe(403);
    expect(await linkCall(serverA.address, desktopD.address, "/link/identity")).toEqual({ status: 200, body: { id: serverA.id, name: "server-a", alwaysOn: true, platform, checksRecipient: true, webAddresses: { ports: expect.arrayContaining([Number(new URL(serverA.url).port)]), hosts: [] } } });
    expect((await linkCall(serverA.address, desktopD.address, "/api/health", "GET")).status).toBe(404);
    expect((await linkCall(serverA.address, desktopD.address, "/api/bots", "GET")).status).toBe(404);
  });

  it("answers only Tako's own programs, on its raw routes too", async () => {
    const ask = (path: string, body: object, headers: Record<string, string> = {}) => linkCall(serverA.address, desktopD.address, path, "POST", { body, headers });
    const health = { "x-tako-method": "GET", "x-tako-path": "/api/health" };
    const refused = { status: 403, body: { error: "The device link answers only Tako's own programs." } };
    for (const origin of ["https://example.com", "null", `http://${serverA.address}:${linked.linkPort}`]) {
      expect(await ask("/link/device-settings", { name: "renamed" }, { origin }), origin).toEqual(refused);
      expect(await ask("/link/app-stream", {}, { ...health, origin }), origin).toEqual(refused);
    }
    expect((await self(serverA)).name).toBe("server-a");
    expect((await ask("/link/device-settings", {})).status).toBe(200);
    expect((await ask("/link/app-stream", {}, health)).status).toBe(200);
  });

  it("keeps its Tailscale name when it starts again while Tailscale is signed out", async () => {
    await serverA.stop();
    await serverA.startSignedOutOfTailscale();
    expect(await self(serverA)).toMatchObject({ id: serverA.id, name: "server-a" });
    await serverA.stop();
    await serverA.start();
  }, 90_000);

  it("shows a rename and an Always on change, made on either Device, on both", async () => {
    const serverAId = serverA.id, desktopDId = desktopD.id;
    const changed = await patch(desktopD, serverAId, { name: "Server A", alwaysOn: false });
    expect(changed).toEqual({ status: 200, body: { id: serverAId, name: "Server A", platform, online: true, alwaysOn: false, lastSeenAt, self: false } });
    expect(await self(serverA)).toMatchObject({ name: "Server A", alwaysOn: false });

    expect((await patch(desktopD, desktopDId, { name: "Desktop D" })).body).toMatchObject({ name: "Desktop D", self: true });
    expect(await within(OFFLINE_WITHIN_MS, () => other(serverA), (device) => device?.name === "Desktop D")).toMatchObject({ id: desktopDId, name: "Desktop D" });
    expect((await patch(desktopD, "no-such-device", { name: "x" })).status).toBe(404);
    expect((await patch(desktopD, desktopDId, { name: "  " })).status).toBe(400);
  });

  it("gives wake links on the tailnet address, which take hooks there and on loopback but serve no app API", async () => {
    const hooksPort = new URL(serverA.hooksUrl).port, tailnetHooks = `http://${serverA.address}:${hooksPort}`;
    const post = async (path: string, body: unknown) => (await fetch(`${serverA.url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json() as Promise<any>;
    const bot = (await post("/api/bots", { name: "Hook probe" })).bot;
    const created = await post("/api/webhooks", { name: "From another Device", prompt: "Note the event", botId: bot.id });
    expect(created.credential.url).toMatch(new RegExp(`^${tailnetHooks.replaceAll(".", "\\.")}/hooks/wh_`));
    const deliver = (url: string, key: string) => fetch(url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: "{}" });
    expect((await deliver(created.credential.url, "over-tailnet")).status).toBe(202);
    expect((await deliver(created.credential.url.replace(tailnetHooks, serverA.hooksUrl), "over-loopback")).status).toBe(202);
    expect((await fetch(`${tailnetHooks}/api/bots`)).status).toBe(404);
    expect((await fetch(`${tailnetHooks}/api/health`)).status).toBe(404);
  });

  it(`shows a stopped Device offline within ${OFFLINE_WITHIN_MS / 1000} s, keeping its name, and online again when it returns`, async () => {
    await serverA.stop();
    const gone = await within(OFFLINE_WITHIN_MS, () => other(desktopD), (device) => device?.online === false);
    expect(gone).toMatchObject({ name: "Server A", online: false, alwaysOn: false });
    expect(gone).not.toHaveProperty("unreachablePort");
    const refused = await patch(desktopD, gone!.id, { name: "Asleep" });
    expect(refused.status).toBe(502);
    expect(refused.body.error).toMatch(recentlyOfflineError("Server A", "."));

    await serverA.start();
    expect(await within(OFFLINE_WITHIN_MS, () => other(desktopD), (device) => device?.online === true)).toMatchObject({ id: gone!.id, name: "Server A", online: true });
  }, 90_000);

  it("calls a Device Tailscale reports on but whose link port refuses unreachable, naming the port and the firewall", async () => {
    await serverA.stopKeepingTailscaleOnline();
    const why = `Server A is on, but Tako there can't be reached on port ${linked.linkPort}; its firewall may be blocking it.`;
    const shown = await within(OFFLINE_WITHIN_MS, () => other(desktopD), (device) => device?.unreachablePort !== undefined);
    expect(shown).toMatchObject({ name: "Server A", online: false, unreachablePort: linked.linkPort });
    expect((await patch(desktopD, shown!.id, { name: "Asleep" })).body.error).toBe(why);

    await serverA.start();
    expect(await within(OFFLINE_WITHIN_MS, () => other(desktopD), (device) => device?.online === true)).not.toHaveProperty("unreachablePort");
  }, 90_000);

  describe("when this Device's own Tailscale command fails", () => {
    const connected = ({ tailnet, devices }: DevicesView) => tailnet && devices.every((device) => device.online);
    const checked = async (count: () => number, times: number) => {
      expect(await within(20_000, async () => count(), (failed) => failed >= times)).toBe(times);
      await new Promise((resolve) => setTimeout(resolve, 500));
    };

    it("keeps the other Devices connected after one failure, and lets in nobody new", async () => {
      expect(await within(20_000, () => view(desktopD), connected)).toSatisfy(connected);
      await checked(desktopD.failTailscaleStatus(1), 1);
      expect(await view(desktopD)).toSatisfy(connected);
      expect((await linkCall(desktopD.address, serverA.address, "/link/identity")).status).toBe(200);
      for (const stranger of [STRANGER_ADDRESS, OFF_TAILNET_ADDRESS]) expect((await linkCall(desktopD.address, stranger, "/link/identity")).status).toBe(403);
    }, 60_000);

    it("counts Tailscale as gone after the second failure in a row, and lets nobody in", async () => {
      await checked(desktopD.failTailscaleStatus(2), 2);
      expect(await view(desktopD)).toMatchObject({ tailnet: false, devices: [{ self: true }, { online: false }] });
      expect((await linkCall(desktopD.address, serverA.address, "/link/identity")).status).toBe(403);
      expect(await within(20_000, () => view(desktopD), connected)).toSatisfy(connected);
    }, 60_000);

    it("counts Tailscale as gone at once when it answers that it is signed out", async () => {
      desktopD.signedOutOfTailscale(true);
      expect(await within(OFFLINE_WITHIN_MS, () => view(desktopD), ({ tailnet }) => !tailnet)).toMatchObject({ tailnet: false, devices: [{ self: true }, { online: false }] });
      desktopD.signedOutOfTailscale(false);
      expect(await within(20_000, () => view(desktopD), connected)).toSatisfy(connected);
    }, 60_000);
  });

  it("keeps upstream pairing for a caller outside the tailnet", async () => {
    const proxied = { "content-type": "application/json", "x-forwarded-for": "203.0.113.7" };
    const opened = await (await fetch(`${desktopD.url}/api/auth/pairing`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: "Phone", scopes: ["client"] }) })).json() as { code: string };
    const paired = await fetch(`${desktopD.url}/api/auth/pair`, { method: "POST", headers: proxied, body: JSON.stringify({ code: opened.code, label: "Phone" }) });
    expect(paired.status).toBe(200);
    const { token } = await paired.json() as { token: string };
    expect((await fetch(`${desktopD.url}/api/bots`, { headers: proxied })).status).toBe(403);
    expect((await fetch(`${desktopD.url}/api/bots`, { headers: { ...proxied, authorization: `Bearer ${token}` } })).status).toBe(200);
  });
});
