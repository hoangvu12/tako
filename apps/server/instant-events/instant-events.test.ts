import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { onListChanged } from "../list-changes.ts";
import { createEventWorld } from "../testing/event-world.ts";
import { linkDevices, type LinkedDevice } from "../testing/linked-devices.ts";
import { freePortBlock } from "../testing/ports.ts";
import { startStandInApp, type StandInApp } from "../testing/stand-in-app.ts";
import { startInstantEvents, type InstantEventsHost } from "./instant-events.ts";

const SOON = { timeout: 20_000, interval: 50 };
const NOTE_ADDED = { app: "stand-in", name: "note_added", input: { list: "Groceries" } };
const SCRIPT = `return (await tako("run_app_action", { app: "stand-in", action: "list_notes", input: {} })).map((note) => note.text).join("\\n");`;

interface Served { Web?: Record<string, { Handlers: Record<string, { Proxy: string }> }>; AllowFunnel?: Record<string, boolean> }

let app: StandInApp, closeDevices: () => Promise<void>, home: LinkedDevice, laptop: LinkedDevice;
let onHome: InstantEventsHost, onLaptop: InstantEventsHost;
let world: ReturnType<typeof createEventWorld>;
let start: (device: LinkedDevice, events: () => ReturnType<typeof createEventWorld>["events"] | undefined) => InstantEventsHost;

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  app = await startStandInApp();
  const linked = await linkDevices(["home-server", "laptop"], () => "device-home-server");
  closeDevices = linked.close;
  [home, laptop] = linked.devices as [LinkedDevice, LinkedDevice];
  await vi.waitFor(() => { for (const { link } of linked.devices) expect(link.devices().filter((device) => device.online)).toHaveLength(2); }, SOON);
  const port = await freePortBlock([0]);
  start = ({ link, dataDir, cli }, events) => {
    process.env.TAKO_TAILSCALE_CLI = cli;
    const host = startInstantEvents({ dataDir, port, link, home: () => home.link.id, arrived: (...sent) => events()!.arrived(...sent), onChange: () => {}, onTick: () => { void events()?.signOffUnwatched(); } });
    delete process.env.TAKO_TAILSCALE_CLI;
    return host;
  };
  onHome = start(home, () => undefined);
  onLaptop = start(laptop, () => world?.events);
  world = createEventWorld(app, {}, () => onLaptop);
}, 40_000);

afterEach(async () => {
  for (const host of [onHome, onLaptop]) host?.stop();
  world.remove();
  await app.close();
  await closeDevices();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const served = (): Served => {
  const file = join(dirname(home.cli), "funnel-home-server.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as Served : {};
};

async function fromTheInternet(address: string, init?: RequestInit): Promise<Response | "no such place"> {
  const { host, pathname, search } = new URL(address), { Web = {}, AllowFunnel = {} } = served();
  const [mount, handler] = Object.entries(AllowFunnel[host] ? Web[host]!.Handlers : {}).find(([path]) => pathname === path || pathname.startsWith(`${path}/`)) ?? [];
  return handler ? fetch(`${handler.Proxy}${pathname.slice(mount!.length)}${search}`, init) : "no such place";
}

const sends = (address: string, body: unknown) => fromTheInternet(address, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const statusOf = async (answer: Promise<Response | string>) => { const got = await answer; return typeof got === "string" ? got : got.status; };
const starts = () => world.events.startsOf(world.manager.listRoutines()[0]!);

async function moveFromScriptToInstant(): Promise<void> {
  await world.save(NOTE_ADDED, SCRIPT);
  await world.afterMinutes(1);
  await onLaptop.turn(true);
  await world.afterMinutes(1);
}

const restartHome = () => { onHome.stop(); onHome = start(home, () => undefined); };
const kept = (device: LinkedDevice) => join(device.dataDir, "instant-events-waiting");
const seesOnline = (from: LinkedDevice, online: boolean) => vi.waitFor(() => expect(from.link.devices().find((device) => !device.self)!.online).toBe(online), SOON);

async function turnLaptop(state: "on" | "off"): Promise<void> {
  laptop.away(state === "off");
  await Promise.all([home, laptop].map((device) => seesOnline(device, state === "on")));
}

async function takeAllPlaces(url: string): Promise<() => Promise<void>> {
  const slow = Array.from({ length: 32 }, () => new AbortController());
  const held = slow.map(({ signal }) => fromTheInternet(url, { method: "POST", signal, duplex: "half", body: new ReadableStream({ start: (body) => body.enqueue(new TextEncoder().encode("{")) }) } as RequestInit).catch(() => {}));
  await expect.poll(() => statusOf(sends(url, { ping: true })), SOON).toBe(429);
  return async () => {
    for (const one of slow) one.abort();
    await Promise.all(held);
  };
}

describe("instant events", { timeout: 60_000 }, () => {
  it("tells the page when they are turned on or off, and nothing while they stay as they are", async () => {
    const told: string[] = [], quietFor = (ms: number) => new Promise((done) => setTimeout(done, ms));
    onListChanged((list) => { if (list === "instant-events") told.push(list); });
    await onLaptop.view();
    await quietFor(200);
    expect(told).toEqual([]);
    await onLaptop.turn(true);
    await vi.waitFor(() => expect(told).toHaveLength(1), SOON);
    await onLaptop.view();
    await quietFor(200);
    expect(told).toHaveLength(1);
    await onLaptop.turn(false);
    await vi.waitFor(() => expect(told).toHaveLength(2), SOON);
  });

  it("starts a routine on another device right away, through the one public address on Home", async () => {
    expect((await onLaptop.turn(true)).address).toBe("https://home-server.fake.ts.net:8443/hooks");
    await world.save(NOTE_ADDED);
    expect(starts()).toBe("now");
    const { url } = app.hooks[0]!;
    expect(await statusOf(sends(url, { text: "Rosa ordered 24 mugs" }))).toBe(200);
    expect(await world.look()).toContain("Rosa ordered 24 mugs");
    expect(await world.afterMinutes(3)).toBeNull();
  });

  it("answers the question an app asks to see that the address is Tako's, and starts nothing for it", async () => {
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    const answer = await fromTheInternet(`${app.hooks[0]!.url}?challenge=abc123`) as Response;
    expect(await answer.text()).toBe("abc123");
    expect(await world.afterMinutes(1)).toBeNull();
  });

  it("opens nothing but the routines' secret paths, and closes one when its routine is deleted", async () => {
    await onLaptop.turn(true);
    const id = await world.save(NOTE_ADDED), { url } = app.hooks[0]!, base = "https://home-server.fake.ts.net";
    for (const wrong of [`${base}:8443/`, `${base}:8443/api/config`, `${base}/hooks`]) expect(await statusOf(sends(wrong, {}))).toBe("no such place");
    for (const wrong of ["/hooks", `/hooks/${"0".repeat(64)}`, "/hooks/../api/config", `/hooks/${url.slice(-64)}/more`]) expect(await statusOf(sends(`${base}:8443${wrong}`, {}))).not.toBe(200);
    world.manager.remove(id);
    world.events.forget(id);
    expect(await statusOf(sends(url, { text: "Too late" }))).toBe(404);
    await expect.poll(() => app.hooks, SOON).toEqual([]);
  });

  it("signs a paused routine off, and up again once it goes on", async () => {
    await onLaptop.turn(true);
    const id = await world.save(NOTE_ADDED), { url } = app.hooks[0]!;
    world.manager.update(id, { enabled: false });
    await world.events.signOffUnwatched();
    expect(app.hooks).toEqual([]);
    expect(await statusOf(sends(url, { text: "Unheard" }))).toBe(404);
    world.manager.update(id, { enabled: true });
    await world.afterMinutes(6);
    await sends(app.hooks[0]!.url, { text: "Heard again" });
    expect(await world.look()).toContain("Heard again");
  });

  it("goes on listening when the app itself says it has no such thing", async () => {
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    const { url } = app.hooks[0]!;
    expect(await statusOf(sends(url, { lookUp: "/notes/999" }))).toBe(500);
    expect(await statusOf(sends(url, { text: "A real one" }))).toBe(200);
    expect(await world.look()).toContain("A real one");
  });

  it("never lets an event send the app's package to an address of its own choosing", async () => {
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    const elsewhere = app.key.address.replace("127.0.0.1", "localhost");
    expect(await statusOf(sends(app.hooks[0]!.url, { fetch: `${elsewhere}/chosen-by-the-sender` }))).toBe(500);
    expect(app.requests.map((request) => request.path)).not.toContain("/chosen-by-the-sender");
    expect(await statusOf(sends(app.hooks[0]!.url, { fetch: `${app.key.address}/answer/200`, seen: "at the app itself" }))).toBe(200);
  });

  it.each([
    ["written in an odd way", (port: number) => `http:\\\\localhost:${port}/inside`],
    ["behind an answer of the app itself", (port: number) => `${app.key.address}/go/${encodeURIComponent(`http://localhost:${port}/inside`)}`],
    ["on another port of the app's own computer", (port: number) => `http://127.0.0.1:${port}/inside`],
  ])("keeps an event away from an address %s", async (_what, address) => {
    const visits: string[] = [];
    const elsewhere = createServer((req, res) => { visits.push(req.url!); res.end("{}"); });
    await new Promise<void>((resolve) => { elsewhere.listen(0, "127.0.0.1", resolve); });
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    expect(await statusOf(sends(app.hooks[0]!.url, { fetch: address((elsewhere.address() as AddressInfo).port) }))).toBe(500);
    elsewhere.close();
    expect(visits).toEqual([]);
  });

  it("keeps one routine's callers from taking the place of all others", async () => {
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    await world.save(NOTE_ADDED);
    const [busy, other] = app.hooks.map((hook) => hook.url) as [string, string];
    const giveBack = await takeAllPlaces(busy);
    expect(await statusOf(sends(other, { text: "Still heard" }))).toBe(200);
    await giveBack();
  });

  it("looks with the script after an event it had no place for", async () => {
    await moveFromScriptToInstant();
    expect(await world.afterMinutes(2)).toBeNull();
    world.addNote("Missed lamp");
    const giveBack = await takeAllPlaces(app.hooks[0]!.url);
    expect(await world.afterMinutes(2)).toContain("Missed lamp");
    await giveBack();
  });

  it("looks with the script after an event that was too large", async () => {
    await moveFromScriptToInstant();
    expect(await world.afterMinutes(2)).toBeNull();
    world.addNote("Missed lamp");
    expect(await statusOf(sends(app.hooks[0]!.url, { text: "x".repeat(300_000) }))).toBe(413);
    expect(await world.afterMinutes(2)).toContain("Missed lamp");
  });

  it("starts once for an event Home sends again because the answer got lost", async () => {
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    const send = () => home.link.call(laptop.link.id, linkRoute("instant-events-arrived", z.any(), z.any()), { id: "the-same", token: app.hooks[0]!.url.slice(-64), sent: { method: "POST", headers: { "content-type": "application/json" }, query: {}, body: '{"text":"Only once"}' } });
    expect(await send()).toMatchObject({ status: 200 });
    expect(await world.look()).toContain("Only once");
    expect(await send()).toMatchObject({ status: 200 });
    expect(await world.afterMinutes(2)).toBeNull();
  });

  it("keeps nothing when the app's package gives an answer nobody could send", async () => {
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    expect(await statusOf(fromTheInternet(`${app.hooks[0]!.url}?challenge=odd`))).toBe(500);
    expect(existsSync(kept(home))).toBe(false);
  });

  it("closes the addresses of a device that left, with what was kept for it", async () => {
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    const { url } = app.hooks[0]!;
    laptop.tailscale({ user: 2002 });
    await vi.waitFor(() => expect(home.link.hasLeft(laptop.link.id)).toBe(true), SOON);
    expect(await statusOf(sends(url, { text: "For nobody" }))).toBe(202);
    await onHome.tick();
    expect(readdirSync(kept(home))).toEqual([]);
    expect(await statusOf(sends(url, { text: "For nobody" }))).toBe(404);
  });

  it("goes back to checking when it is turned off, without reporting again what the app already told", async () => {
    await moveFromScriptToInstant();
    const { url } = app.hooks[0]!;
    world.addNote("Blue vase");
    await sends(url, { text: "Blue vase" });
    expect(await world.look()).toContain("Blue vase");
    await onLaptop.turn(false);
    expect(await world.afterMinutes(2)).toBeNull();
    expect(starts()).toBe("minute-or-now");
    expect(app.hooks).toEqual([]);
    expect(await statusOf(sends(url, { text: "Unheard" }))).toBe("no such place");
    world.addNote("Red vase");
    expect(await world.afterMinutes(1)).toContain("Red vase");
  });

  it("starts for what the app hadn't told yet when it is turned off", async () => {
    await moveFromScriptToInstant();
    expect(await world.afterMinutes(2)).toBeNull();
    world.addNote("Missed lamp");
    await onLaptop.turn(false);
    expect(await world.afterMinutes(2)).toContain("Missed lamp");
  });

  it("tries again to close the address when Tailscale couldn't say whether it was open", async () => {
    await onHome.turn(true);
    home.tailscale({ serveStatusFails: true });
    await onHome.turn(false);
    home.tailscale({ serveStatusFails: false });
    await onHome.tick();
    expect(served()).toEqual({});
  });

  it("has an address when it is turned on again while it still closes", async () => {
    await onHome.turn(true);
    home.tailscale({ offTakesMs: 2_000 });
    const off = onHome.turn(false);
    await expect.poll(async () => (await onHome.view()).address, SOON).toBeNull();
    await onHome.turn(true);
    await off;
    expect(await onHome.view()).toMatchObject({ on: true, address: "https://home-server.fake.ts.net:8443/hooks" });
    expect(served().AllowFunnel).toEqual({ "home-server.fake.ts.net:8443": true });
  });

  it("moves a routine that was checked by a script to right away once it is turned on", async () => {
    await world.save(NOTE_ADDED, SCRIPT);
    await world.afterMinutes(1);
    expect(starts()).toBe("minute-or-now");
    await onLaptop.turn(true);
    await world.afterMinutes(1);
    expect(starts()).toBe("now");
    await sends(app.hooks[0]!.url, { text: "Green cup" });
    expect(await world.look()).toContain("Green cup");
  });

  it("keeps what came while the routine's device was off, and hands it over when it is back", async () => {
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    await turnLaptop("off");
    expect(await statusOf(sends(app.hooks[0]!.url, { text: "While you were out" }))).toBe(202);
    await turnLaptop("on");
    await onHome.tick();
    expect(await world.look()).toContain("While you were out");
  });

  it("tries a kept event again when the app's package failed on it", async () => {
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    await turnLaptop("off");
    expect(await statusOf(sends(app.hooks[0]!.url, { lookUp: "/notes/1" }))).toBe(202);
    await turnLaptop("on");
    app.acceptOnlyToken("not-yet");
    for (let minute = 0; minute < 7; minute++) await onHome.tick();
    app.acceptOnlyToken(app.key.token);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 16 * 60_000 });
    await onHome.tick();
    expect(await world.look()).toContain("When a note is added");
  });

  it("hands over what it kept although a power cut left half files beside it", async () => {
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    await turnLaptop("off");
    mkdirSync(kept(home), { recursive: true });
    for (const half of ["1-half.json", "1-half.json.1.tmp"]) writeFileSync(join(kept(home), half), "{\"token");
    expect(await statusOf(sends(app.hooks[0]!.url, { text: "While you were out" }))).toBe(202);
    await turnLaptop("on");
    await onHome.tick();
    expect(await world.look()).toContain("While you were out");
    expect(readdirSync(kept(home))).toEqual([]);
  });

  it("deletes old kept events on a device that is no longer Home", async () => {
    mkdirSync(kept(laptop), { recursive: true });
    writeFileSync(join(kept(laptop), "1-old.json"), JSON.stringify({ id: "old", token: "0".repeat(64), at: 1, sent: { method: "POST", headers: {}, query: {}, body: "" } }));
    await onLaptop.tick();
    expect(readdirSync(kept(laptop))).toEqual([]);
  });

  it.each([
    [404, "didn't know the way", "No such device link route."],
    [403, "didn't know Home", "Only the owner's own devices may call this device."],
  ])("keeps an event for a device that answered %i and %s for a moment", async (status, _what, says) => {
    await onLaptop.turn(true);
    await world.save(NOTE_ADDED);
    laptop.link.handle(linkRoute("instant-events-arrived", z.any(), z.any()), async () => { throw new DeviceLinkError(status, says); });
    expect(await statusOf(sends(app.hooks[0]!.url, { text: "During the update" }))).toBe(202);
    onLaptop.stop();
    onLaptop = start(laptop, () => world.events);
    await onHome.tick();
    expect(await world.look()).toContain("During the update");
  });

  it("looks again with the script when the run for what it missed failed", async () => {
    await moveFromScriptToInstant();
    expect(await world.afterMinutes(2)).toBeNull();
    world.addNote("Missed lamp");
    restartHome();
    expect(await world.afterMinutes(1, { fails: true })).toContain("Missed lamp");
    expect(await world.afterMinutes(20)).toContain("Missed lamp");
  });

  it("doesn't look again with the script when the person stopped the run for what it missed", async () => {
    await moveFromScriptToInstant();
    expect(await world.afterMinutes(2)).toBeNull();
    world.addNote("Missed lamp");
    restartHome();
    expect(await world.afterMinutes(1, { stopped: true })).toContain("Missed lamp");
    expect(await world.afterMinutes(20)).toBeNull();
  });

  it("looks once with the script after Home was cut off from the internet", async () => {
    await moveFromScriptToInstant();
    expect(await world.afterMinutes(2)).toBeNull();
    home.tailscale({ online: false });
    await onHome.tick();
    world.addNote("Missed lamp");
    home.tailscale({ online: true });
    await Promise.all([home, laptop].map((device) => seesOnline(device, true)));
    await onHome.tick();
    expect(await world.afterMinutes(2)).toContain("Missed lamp");
    expect(await world.afterMinutes(3)).toBeNull();
  });

  it("looks once with the script when Home comes back, and starts only for what the app couldn't tell", async () => {
    await moveFromScriptToInstant();
    world.addNote("Blue vase");
    await sends(app.hooks[0]!.url, { text: "Blue vase" });
    expect(await world.look()).toContain("Blue vase");
    expect(await world.afterMinutes(2)).toBeNull();
    restartHome();
    expect(await world.afterMinutes(2)).toBeNull();
    world.addNote("Missed lamp");
    expect(await world.afterMinutes(2)).toBeNull();
    restartHome();
    expect(await world.afterMinutes(2)).toContain("Missed lamp");
    expect(await world.afterMinutes(3)).toBeNull();
  });

  it("gives Tailscale's own page to allow it once, and opens the address after that", async () => {
    home.tailscale({ funnel: "ask-owner" });
    expect(await onLaptop.turn(true)).toMatchObject({ on: true, address: null, allowAt: "https://login.tailscale.com/f/funnel?node=nFAKE" });
    expect(await world.prepare(NOTE_ADDED)).toEqual({ error: expect.stringContaining("https://login.tailscale.com/f/funnel?node=nFAKE") });
    home.tailscale({ funnel: undefined });
    await expect.poll(async () => (await onLaptop.view()).address, { timeout: 20_000, interval: 1_000 }).toBe("https://home-server.fake.ts.net:8443/hooks");
  });

  it.each([
    ["Tailscale is signed out there", { signedOut: true }, "isn't signed in on home-server"],
    ["another program has that Tailscale address", { served: { Web: { "home-server.fake.ts.net:8443": { Handlers: { "/": { Proxy: "http://127.0.0.1:3000" } } } } } }, "Another program"],
  ])("stays off and says why when %s", async (_what, change, why) => {
    home.tailscale(change);
    await expect(onHome.turn(true)).rejects.toThrow(why);
    expect(await onHome.view()).toMatchObject({ on: false, address: null });
    expect(served()).toEqual({});
  });
});
