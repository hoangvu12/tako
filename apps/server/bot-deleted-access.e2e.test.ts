import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const OWN_ONLY = { [OWN_ONLY_HEADER]: "1" };
const POLL = { timeout: 60_000, interval: 250 };

let linked: LinkedServers;
let home: LinkedServer;
let laptopC: LinkedServer;

async function ok(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<any> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { ...headers, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  expect(response.status, `${method} ${path}: ${text}`).toBeLessThan(300);
  return text ? JSON.parse(text) : null;
}

const mayUse = async (label: string, site: string) => ({
  secrets: ((await ok(home, "GET", "/api/saved-secrets")).secrets as any[]).filter((secret) => secret.label === label).map((secret) => secret.bots),
  logins: ((await ok(home, "GET", "/api/logins")).logins as any[]).filter((login) => login.site === site).map((login) => login.bots),
});

async function botWithAccess(name: string): Promise<{ id: string; label: string; site: string }> {
  const { id } = (await ok(laptopC, "POST", "/api/bots", { name })).bot;
  const label = `${name} key`, site = `${name.toLowerCase()}.example`;
  await expect.poll(async () => (await fetch(`${laptopC.url}/api/saved-secrets`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label, bots: [id], value: "fake-value" }) })).status, POLL).toBe(200);
  await ok(laptopC, "POST", "/api/logins", { site, username: "someone", password: "fake-password", bots: [id] });
  expect(await mayUse(label, site)).toEqual({ secrets: [[id]], logins: [[id]] });
  return { id, label, site };
}

beforeAll(async () => {
  process.env.DUSK_VERIFY_HOME_OUTSIDE = "1";
  linked = await launchLinkedServers(["home", "laptop-c"]);
  [home, laptopC] = linked.servers as [LinkedServer, LinkedServer];
  await ok(laptopC, "PUT", "/api/home", { home: home.id });
}, 120_000);

afterAll(async () => {
  await linked?.close();
  delete process.env.DUSK_VERIFY_HOME_OUTSIDE;
}, 60_000);

describe.skipIf(process.platform === "win32")("deleting a bot removes its access", () => {
  it("once Home is back, when Home was offline and the device restarted meanwhile; a bot that still exists keeps its own", async () => {
    const gone = await botWithAccess("Heron"), stays = await botWithAccess("Egret");
    await home.stop();
    await ok(laptopC, "DELETE", `/api/bots/${gone.id}`);
    await laptopC.stop();
    await laptopC.start();
    await home.start();
    await expect.poll(() => mayUse(gone.label, gone.site), POLL).toEqual({ secrets: [], logins: [[]] });
    expect(await mayUse(stays.label, stays.site)).toEqual({ secrets: [[stays.id]], logins: [[stays.id]] });
  }, 180_000);

  it("on a device it once left, which keeps everything while the bot's device is only offline", async () => {
    const { id } = (await ok(laptopC, "POST", "/api/bots", { name: "Crane" })).bot;
    await ok(laptopC, "POST", "/api/webhooks", { name: "Crane form", prompt: "Read it.", botId: id });
    const { confirm } = await ok(laptopC, "GET", `/api/device-moves/${id}/plan?deviceId=${home.id}`);
    await ok(laptopC, "POST", `/api/device-moves/${id}`, { deviceId: home.id, confirm });
    await expect.poll(async () => (await ok(laptopC, "GET", `/api/device-moves/${id}`)).move?.state, POLL).toBe("moved");
    const hooks = async () => ((await ok(laptopC, "GET", "/api/webhooks", undefined, OWN_ONLY)).webhooks as any[]).filter((hook) => hook.botId === id).length;
    await home.stop();
    await new Promise((resolve) => setTimeout(resolve, 20_000));
    expect(await hooks()).toBe(1);
    await home.start();
    await ok(home, "DELETE", `/api/bots/${id}`);
    await expect.poll(hooks, POLL).toBe(0);
  }, 180_000);

  it("on Home and on the device it once left, once the bot's device is back after the others forgot it", async () => {
    const { id } = (await ok(home, "POST", "/api/bots", { name: "Stilt" })).bot;
    await ok(home, "POST", "/api/webhooks", { name: "Stilt form", prompt: "Read it.", botId: id });
    await ok(home, "POST", "/api/saved-secrets", { label: "Stilt key", bots: [id], value: "fake-value" });
    await ok(home, "POST", "/api/logins", { site: "stilt.example", username: "someone", password: "fake-password", bots: [id] });
    const { confirm } = await ok(home, "GET", `/api/device-moves/${id}/plan?deviceId=${laptopC.id}`);
    await ok(home, "POST", `/api/device-moves/${id}`, { deviceId: laptopC.id, confirm });
    await expect.poll(async () => (await ok(home, "GET", `/api/device-moves/${id}`)).move?.state, POLL).toBe("moved");
    const hooks = async () => ((await ok(home, "GET", "/api/webhooks", undefined, OWN_ONLY)).webhooks as any[]).filter((hook) => hook.botId === id).length;

    await laptopC.unlink();
    await ok(laptopC, "DELETE", `/api/bots/${id}`, undefined, OWN_ONLY);
    expect(await mayUse("Stilt key", "stilt.example")).toEqual({ secrets: [[id]], logins: [[id]] });
    expect(await hooks()).toBe(1);
    await laptopC.stop();
    laptopC.relink();
    await laptopC.start();
    await expect.poll(() => mayUse("Stilt key", "stilt.example"), POLL).toEqual({ secrets: [], logins: [[]] });
    await expect.poll(hooks, POLL).toBe(0);
  }, 180_000);
});
