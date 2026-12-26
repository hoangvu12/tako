import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import type { LinkWire } from "./testing/link-wire.ts";

const POLL = { timeout: 20_000, interval: 100 };
const BEFORE_A_POLL_ENDS_ITSELF = { timeout: 9_000, interval: 50 };
interface Bot { id: string; name: string }

let linked: LinkedServers;
let home: LinkedServer;
let desk: LinkedServer;
let laptop: LinkedServer;
let oldDesk: LinkWire;
let oldLaptop: LinkWire;
let scout: Bot;

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}
const on = (server: LinkedServer, path: string) => `${path}?onDevice=${server.id}`;
const namesOn = async (server: LinkedServer): Promise<string[]> => (await api(server, "GET", on(server, "bots"))).bots.map((bot: Bot) => bot.name);
const seenFromHome = async () => Object.fromEntries((await api(home, "GET", "devices")).devices.map((one: { name: string; online: boolean }) => [one.name, one.online]));
const createOnDesk = (name: string) => api(home, "POST", on(desk, "bots"), { name });

beforeAll(async () => {
  linked = await launchLinkedServers(["home-a", "desk-b", "laptop-c"], { wires: true });
  [home, desk, laptop] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  [, oldDesk, oldLaptop] = linked.wires as [LinkWire, LinkWire, LinkWire];
  await api(home, "PUT", "home", { home: home.id });
  scout = (await api(desk, "POST", "bots", { name: "Scout" })).bot;
  await vi.waitFor(async () => expect((await api(home, "GET", "bots?messages=0")).bots.some((bot: Bot) => bot.id === scout.id)).toBe(true), POLL);
}, 120_000);

afterAll(async () => { await linked?.close(); }, 60_000);

describe.each([["this release", false], ["the current release, which does not check who a request is for", true]])("with other devices on %s", (_, currentRelease) => {
  beforeAll(async () => {
    for (const wire of linked.wires) wire.actAsCurrentRelease(currentRelease);
    await Promise.all([oldDesk, oldLaptop].map((wire) => {
      const asked = wire.passed.length;
      return vi.waitFor(() => expect(wire.passed.slice(asked)).toContainEqual(expect.objectContaining({ route: "identity", from: home.address, ended: true })), POLL);
    }));
  }, 30_000);

  it("nothing meant for a device reaches the one that got its last address, before and after the next read", async () => {
    await vi.waitFor(async () => expect(await seenFromHome()).toEqual({ "home-a": true, "desk-b": true, "laptop-c": true }), POLL);
    desk.inTailnet(false);
    laptop.takeAddressOf(oldDesk);
    const refused = { status: 503, error: expect.stringMatching(/^desk-b is offline .*so nothing was changed\.$/) };
    expect(await createOnDesk("Misplaced")).toMatchObject(refused);
    await expect.poll(seenFromHome, POLL).toEqual({ "home-a": true, "desk-b": false, "laptop-c": true });
    expect(await createOnDesk("Misplaced")).toMatchObject(refused);
    expect(await api(home, "PATCH", `bots/${scout.id}`, { name: "Misplaced" })).toMatchObject(refused);
    for (const server of [home, desk, laptop]) expect(await namesOn(server), server.host).not.toContain("Misplaced");
  }, 60_000);

  it("a device that comes back on a new address is reached there", async () => {
    desk.takeAddressOf(oldLaptop);
    await expect.poll(seenFromHome, POLL).toEqual({ "home-a": true, "desk-b": true, "laptop-c": true });
    expect(await createOnDesk("Back on desk")).toMatchObject({ status: 201 });
    expect(await namesOn(desk)).toContain("Back on desk");
    expect(await namesOn(laptop)).not.toContain("Back on desk");
  }, 60_000);

  it("two devices that swap addresses each keep getting only what is meant for them", async () => {
    desk.takeAddressOf(oldDesk);
    laptop.takeAddressOf(oldLaptop);
    const early = (await createOnDesk("Early")).status;
    expect([201, 503]).toContain(early);
    await vi.waitFor(async () => expect((await createOnDesk("Settled")).status).toBe(201), POLL);
    expect((await namesOn(desk)).includes("Early")).toBe(early === 201);
    for (const name of ["Early", "Settled"]) expect(await namesOn(laptop)).not.toContain(name);
    await vi.waitFor(async () => expect(await api(home, "POST", on(laptop, "bots"), { name: "For the laptop" })).toMatchObject({ status: 201 }), POLL);
    expect(await namesOn(laptop)).toContain("For the laptop");
  }, 60_000);

  it("an open poll ends when another device answers at its address", async () => {
    await vi.waitFor(async () => expect(await seenFromHome()).toEqual({ "home-a": true, "desk-b": true, "laptop-c": true }), POLL);
    const release = oldDesk.hold(({ route }) => route === "app-events");
    try {
      const asked = oldDesk.passed.length;
      const poll = await vi.waitFor(() => {
        const found = oldDesk.passed.slice(asked).find(({ route, ended }) => route === "app-events" && !ended);
        expect(found).toBeDefined();
        return found!;
      }, POLL);
      oldDesk.leadTo(laptop.address);
      await expect.poll(() => poll.ended, BEFORE_A_POLL_ENDS_ITSELF).toBe(true);
    } finally {
      oldDesk.leadTo(desk.address);
      release();
    }
  }, 60_000);
});
