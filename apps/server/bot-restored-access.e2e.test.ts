import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 60_000, interval: 250 };

let linked: LinkedServers;
let home: LinkedServer;
let laptopC: LinkedServer;
let desktopF: LinkedServer;

async function own(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { [OWN_ONLY_HEADER]: "1", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  expect(response.status, `${method} ${path}: ${text}`).toBeLessThan(300);
  return text ? JSON.parse(text) : null;
}

const made = async (server: LinkedServer, name: string, id?: string): Promise<string> => (await own(server, "POST", "/api/bots", { name, id })).bot.id;
const give = async (server: LinkedServer, id: string, what: string) => {
  await expect.poll(async () => (await fetch(`${server.url}/api/saved-secrets`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: `${what} key`, bots: [id], value: "fake-value" }) })).status, POLL).toBe(200);
  await own(server, "POST", "/api/logins", { site: `${what.toLowerCase()}.example`, username: "someone", password: "fake-password", bots: [id] });
};
const mayUse = async (id: string) => ({
  secrets: ((await own(home, "GET", "/api/saved-secrets")).secrets as any[]).filter((secret) => secret.bots.includes(id)).map((secret) => secret.label),
  logins: ((await own(home, "GET", "/api/logins")).logins as any[]).filter((login) => login.bots.includes(id)).map((login) => login.site),
});
const NOTHING = { secrets: [], logins: [] };
const moveToHome = async (id: string) => {
  const { confirm } = await own(laptopC, "GET", `/api/device-moves/${id}/plan?deviceId=${home.id}`);
  await own(laptopC, "POST", `/api/device-moves/${id}`, { deviceId: home.id, confirm });
  await expect.poll(async () => (await own(laptopC, "GET", `/api/device-moves/${id}`)).move?.state, POLL).toBe("moved");
};
const hooksOnLaptop = async (id: string) => ((await own(laptopC, "GET", "/api/webhooks")).webhooks as any[]).filter((hook) => hook.botId === id).length;

beforeAll(async () => {
  process.env.DUSK_VERIFY_HOME_OUTSIDE = "1";
  linked = await launchLinkedServers(["home", "laptop-c", "desktop-f"]);
  [home, laptopC, desktopF] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  await vi.waitFor(() => own(laptopC, "PUT", "/api/home", { home: home.id }), POLL);
  await vi.waitFor(async () => { if ((await own(desktopF, "GET", "/api/home")).home !== home.id) throw new Error("desktop-f has not heard which device is Home"); }, POLL);
}, 120_000);

afterAll(async () => {
  await linked?.close();
  delete process.env.DUSK_VERIFY_HOME_OUTSIDE;
}, 60_000);

describe.skipIf(process.platform === "win32")("a bot restored under its id before every device heard it was deleted", () => {
  it("keeps what it got on Home when the device that deleted it is back", async () => {
    const heron = await made(laptopC, "Heron"), gone = await made(laptopC, "Egret");
    await give(laptopC, heron, "Earlier");
    await give(laptopC, gone, "Egret");
    await home.stop();
    await own(laptopC, "DELETE", `/api/bots/${heron}`);
    await own(laptopC, "DELETE", `/api/bots/${gone}`);
    await laptopC.stop();
    await home.start();
    await made(home, "Heron", heron);
    await give(home, heron, "Heron");
    await laptopC.start();
    await expect.poll(() => mayUse(gone), POLL).toEqual(NOTHING);
    expect(await mayUse(heron)).toEqual({ secrets: ["Earlier key", "Heron key"], logins: ["earlier.example", "heron.example"] });
  }, 180_000);

  it("keeps all it has when Home lists it on another device", async () => {
    const wren = await made(laptopC, "Wren"), gone = await made(laptopC, "Finch");
    for (const [id, what] of [[wren, "Wren"], [gone, "Finch"]] as const) await give(laptopC, id, what);
    await laptopC.unlink();
    for (const id of [wren, gone]) await own(laptopC, "DELETE", `/api/bots/${id}`);
    await made(desktopF, "Wren", wren);
    await expect.poll(async () => (await (await fetch(`${home.url}/api/bots?messages=0`)).json() as { bots: { id: string }[] }).bots.some((bot) => bot.id === wren), POLL).toBe(true);
    laptopC.relink();
    await expect.poll(() => mayUse(gone), POLL).toEqual(NOTHING);
    expect(await mayUse(wren)).toEqual({ secrets: ["Wren key"], logins: ["wren.example"] });
  }, 180_000);

  it("keeps what it got since, and loses only what it had, when Home can't see the device it lives on", async () => {
    const crane = await made(laptopC, "Crane");
    await give(laptopC, crane, "Crane");
    await laptopC.unlink();
    await own(laptopC, "DELETE", `/api/bots/${crane}`);
    await made(desktopF, "Crane", crane);
    await give(desktopF, crane, "Later");
    await desktopF.unlink();
    laptopC.relink();
    try {
      await expect.poll(() => mayUse(crane), POLL).toEqual({ secrets: ["Later key"], logins: ["later.example"] });
    } finally {
      desktopF.relink();
    }
  }, 180_000);

  it("keeps what it got since when a device it once lived on hears of the deletion last", async () => {
    const stilt = await made(laptopC, "Stilt"), gone = await made(laptopC, "Plover");
    await own(laptopC, "POST", "/api/webhooks", { name: "Stilt form", prompt: "Read it.", botId: stilt });
    await give(laptopC, gone, "Plover");
    await moveToHome(stilt);
    await laptopC.unlink();
    await own(home, "DELETE", `/api/bots/${stilt}`);
    await made(desktopF, "Stilt", stilt);
    await give(desktopF, stilt, "Stilt");
    await desktopF.unlink();
    laptopC.relink();
    try {
      await expect.poll(() => hooksOnLaptop(stilt), POLL).toBe(0);
      await own(laptopC, "DELETE", `/api/bots/${gone}`);
      await expect.poll(() => mayUse(gone), POLL).toEqual(NOTHING);
      expect(await mayUse(stilt)).toEqual({ secrets: ["Stilt key"], logins: ["stilt.example"] });
    } finally {
      desktopF.relink();
    }
  }, 180_000);

  it("keeps its API key, saved commands and webhooks on the device it once left when it was restored there", async () => {
    const dunlin = await made(laptopC, "Dunlin"), gone = await made(laptopC, "Knot");
    for (const id of [dunlin, gone]) {
      await own(laptopC, "POST", "/api/webhooks", { name: "Form", prompt: "Read it.", botId: id });
      await moveToHome(id);
    }
    await laptopC.unlink();
    for (const id of [dunlin, gone]) await own(home, "DELETE", `/api/bots/${id}`);
    await made(laptopC, "Dunlin", dunlin);
    await own(laptopC, "POST", `/api/bots/${dunlin}/bot-api`, { enabled: true });
    await own(laptopC, "POST", `/api/bots/${dunlin}/command-allowlist`, { command: "make deploy", cwd: "/tmp", providerInstanceId: "claude" });
    laptopC.relink();
    await expect.poll(() => hooksOnLaptop(gone), POLL).toBe(0);
    expect(await hooksOnLaptop(dunlin)).toBe(1);
    expect(await own(laptopC, "GET", `/api/bots/${dunlin}/bot-api`)).toMatchObject({ enabled: true });
    expect((await own(laptopC, "GET", `/api/bots/${dunlin}/command-allowlist`)).rules).toMatchObject([{ command: "make deploy" }]);
  }, 180_000);
});
