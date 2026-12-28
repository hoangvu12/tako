import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 60_000, interval: 250 };
const homeOutsideBefore = process.env.TAKO_VERIFY_HOME_OUTSIDE;
const GONE = { status: 503, error: "Gone." };

let linked: LinkedServers;
let laptopC: LinkedServer;
let desktopF: LinkedServer;
let deskA: LinkedServer;
const lettingThrough: Array<() => void> = [];

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}/api/${path}`, { method, headers: { [OWN_ONLY_HEADER]: "1", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
async function ok(...asked: Parameters<typeof api>): Promise<any> {
  const answer = await api(...asked);
  expect(answer.status, `${asked[1]} ${asked[2]}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
}
const botOn = async (server: LinkedServer, id: string) => ((await ok(server, "GET", "bots?messages=0")).bots as any[]).find((bot) => bot.id === id);
const livesOn = async (id: string) => (await Promise.all(linked.servers.map(async (server) => { const bot = await botOn(server, id); return bot && !bot.movedTo ? [server.host] : []; }))).flat();
const moveState = async (id: string) => (await ok(laptopC, "GET", `device-moves/${id}`)).move?.state;
const routineOn = async (server: LinkedServer, bot: string) => ((await ok(server, "GET", "routines")).routines as any[]).filter((one) => one.botId === bot).map((one) => one.enabled);
const waitsOn = async (server: LinkedServer, bot: string) => ((await ok(server, "GET", "waits")).waits as any[]).filter((wait) => wait.botId === bot).map((wait) => wait.label);
const heard = async (server: LinkedServer, bot: string) => ((await ok(server, "GET", "notifications")).notifications as any[]).filter((one) => one.botId === bot).map((one) => one.body as string);
const asideOn = (server: LinkedServer, name: string) => { const folder = join(server.dataDir, "set-aside-bots"); return existsSync(folder) ? readdirSync(folder).filter((one) => one.startsWith(`${name} `)).map((one) => join(folder, one)) : []; };
const wireTo = (server: LinkedServer) => linked.wires[linked.servers.indexOf(server)]!;
const gone = (server: LinkedServer, routes: string[]) => { const back = wireTo(server).answerInstead(({ route }) => routes.includes(route), GONE); lettingThrough.push(back); return back; };

async function botWithItsThings(name: string) {
  const { bot } = await ok(laptopC, "POST", "bots", { name });
  await ok(laptopC, "POST", "routines", { name: "Morning note", prompt: "Say good morning.", botId: bot.id, schedule: { type: "daily", time: "09:00", weekdays: [1], timezone: "UTC" } });
  writeFileSync(laptopC.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "wait", match: ["Wait for lunch"], reply: "Done.", steps: [{ tool: "wait_until", arguments: { label: "lunch", kind: "time", minutes: 600 } }] }] } }));
  await ok(laptopC, "POST", `bots/${bot.id}/messages`, { text: "Wait for lunch" });
  await expect.poll(() => waitsOn(laptopC, bot.id), POLL).toEqual(["lunch"]);
  await expect.poll(async () => (await botOn(laptopC, bot.id)).busy, POLL).toBe(false);
  mkdirSync(join(laptopC.dataDir, "workspaces", bot.id), { recursive: true });
  writeFileSync(join(laptopC.dataDir, "workspaces", bot.id, "plan.txt"), "dig");
  return bot as { id: string; threadId: string };
}
const startMove = (bot: { id: string }) => ok(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id });

beforeAll(async () => {
  process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
  linked = await launchLinkedServers(["laptop-c", "desktop-f", "desk-a"], { scripted: true, wires: true, env: { TAKO_TEST_MOVE_UNANSWERED_MS: "6000" } });
  [laptopC, desktopF, deskA] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  await vi.waitFor(() => ok(laptopC, "PUT", "home", { home: laptopC.id }), POLL);
}, 120_000);
afterEach(() => { for (const letThrough of lettingThrough.splice(0)) letThrough(); });
afterAll(async () => {
  await linked?.close();
  if (homeOutsideBefore === undefined) delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
  else process.env.TAKO_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

it("a bot whose new device disappears as it arrives lives on where it was, and the copy that did arrive never wakes and is discarded later without its access", async () => {
  const bot = await botWithItsThings("Kestrel");
  await expect.poll(async () => (await api(laptopC, "POST", "saved-secrets", { label: "Shop key", bots: [bot.id], value: "fake-shop-key" })).status, POLL).toBe(200);
  expect(await heard(laptopC, bot.id)).toEqual(["Done."]);
  const answers = wireTo(desktopF).replaceAnswer(({ route }) => route === "bot-move-done", { status: 504, error: "Too slow." });
  lettingThrough.push(answers);
  const back = gone(desktopF, ["bot-move-abandon"]);
  await startMove(bot);
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");
  expect(await livesOn(bot.id)).toEqual(["laptop-c"]);
  expect(await routineOn(laptopC, bot.id)).toEqual([true]);
  expect(await waitsOn(laptopC, bot.id)).toEqual(["lunch"]);
  expect((await heard(laptopC, bot.id)).filter((body) => body.includes("Kestrel didn't move to desktop-f and is still on laptop-c."))).toHaveLength(1);
  await ok(laptopC, "PATCH", `bots/${bot.id}`, { name: "Kes" });

  expect((await botOn(desktopF, bot.id)).movedTo).toMatchObject({ state: "moving" });
  expect(await routineOn(desktopF, bot.id)).toEqual([false]);
  expect(await waitsOn(desktopF, bot.id)).toEqual(["lunch"]);
  await expect.poll(() => heard(desktopF, bot.id), POLL).toEqual(["Kestrel is on desktop-f but not active yet. It waits for laptop-c to finish the move."]);
  await desktopF.stop();
  await desktopF.start();
  expect((await botOn(desktopF, bot.id)).movedTo).toMatchObject({ state: "moving" });

  back();
  await expect.poll(() => botOn(desktopF, bot.id), POLL).toBeUndefined();
  expect(await routineOn(desktopF, bot.id)).toEqual([]);
  expect(await waitsOn(desktopF, bot.id)).toEqual([]);
  expect(await livesOn(bot.id)).toEqual(["laptop-c"]);
  expect(((await ok(laptopC, "GET", "saved-secrets")).secrets as any[]).find((one) => one.label === "Shop key")?.bots).toEqual([bot.id]);
  answers();
  await startMove(bot);
  await expect.poll(() => moveState(bot.id), POLL).toBe("moved");
  expect(await botOn(desktopF, bot.id)).toMatchObject({ name: "Kes" });
  expect(await heard(desktopF, bot.id)).toContain("Done.");
}, 240_000);

it("a reminder cancelled and a routine deleted after a failed move leave every list, though the new device is off with its copies", async () => {
  const bot = await botWithItsThings("Whimbrel");
  const listed = async (server: LinkedServer) => {
    const lists = await Promise.all(["waits", "routines"].map(async (list) => (await fetch(`${server.url}/api/${list}`)).json() as Promise<any>));
    return { away: lists[0].missingDevices.map((device: any) => device.name), names: [...lists[0].waits, ...lists[1].routines].filter((row) => row.botId === bot.id).map((row) => row.name ?? row.label) };
  };
  lettingThrough.push(wireTo(desktopF).replaceAnswer(({ route }) => route === "bot-move-done", { status: 504, error: "Too slow." }));
  gone(desktopF, ["bot-move-abandon"]);
  await startMove(bot);
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");
  expect(await waitsOn(desktopF, bot.id)).toEqual(["lunch"]);
  for (const server of [laptopC, deskA]) await expect.poll(() => listed(server), POLL).toEqual({ away: [], names: ["lunch", "Morning note"] });
  await desktopF.stop();
  for (const server of [laptopC, deskA]) await expect.poll(() => listed(server), POLL).toEqual({ away: ["desktop-f"], names: ["lunch", "Morning note"] });

  const [wait] = ((await ok(laptopC, "GET", "waits")).waits as any[]).filter((one) => one.botId === bot.id);
  const [routine] = ((await ok(laptopC, "GET", "routines")).routines as any[]).filter((one) => one.botId === bot.id);
  await ok(laptopC, "POST", `waits/${wait.id}/cancel`);
  await ok(laptopC, "DELETE", `routines/${routine.id}`);
  for (const server of [laptopC, deskA]) await expect.poll(() => listed(server), { timeout: 15_000, interval: 250 }).toEqual({ away: ["desktop-f"], names: [] });
  await desktopF.start();
}, 240_000);

it("a restart of the old device before the bot is handed over leaves the bot there, working", async () => {
  const bot = await botWithItsThings("Plover");
  gone(desktopF, ["bot-move-done"]);
  await startMove(bot);
  await expect.poll(() => wireTo(desktopF).passed.filter(({ route }) => route === "bot-move-done").length, POLL).toBeGreaterThan(0);
  await laptopC.stop();
  await laptopC.start();
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");
  expect(await livesOn(bot.id)).toEqual(["laptop-c"]);
  expect(await routineOn(laptopC, bot.id)).toEqual([true]);
  expect(await waitsOn(laptopC, bot.id)).toEqual(["lunch"]);
  await expect.poll(() => botOn(desktopF, bot.id), POLL).toBeUndefined();
}, 120_000);

it("a run set for later still happens at its time, once, when the move fails before the hand-over", async () => {
  const { bot } = await ok(laptopC, "POST", "bots", { name: "Redshank" });
  const { routine } = await ok(laptopC, "POST", "routines", { name: "Morning note", prompt: "Say good morning.", botId: bot.id, schedule: { type: "daily", time: "09:00", weekdays: [1], timezone: "UTC" } });
  const script = (key: string, reply: string, steps: unknown[]) => writeFileSync(laptopC.planPath, JSON.stringify({ [bot.id]: { script: [{ key, match: ["Say good morning"], reply, steps }] } }));
  const runs = async () => ((await ok(laptopC, "GET", "routines")).runs as any[]).filter((run) => run.routineId === routine.id);
  const later = async () => (await runs()).filter((run) => run.againOf);
  script("first", "Again in a minute.", [{ tool: "trigger", arguments: { action: "again", in_minutes: 1 } }]);
  await ok(laptopC, "POST", `routines/${routine.id}/run`);
  await expect.poll(async () => (await runs()).map((run) => run.status).sort(), POLL).toEqual(["completed", "queued"]);
  const [{ retryAt }] = await later();
  script("second", "Good morning.", []);

  gone(desktopF, ["bot-move-done"]);
  const { status, body } = await api(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id });
  expect(status).toBe(409);
  await ok(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id, confirm: body.confirm });
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");

  await expect.poll(async () => (await later()).map((run) => run.status), { timeout: 120_000, interval: 250 }).toEqual(["completed"]);
  const [run] = await later();
  expect(run.startedAt).toBeGreaterThanOrEqual(retryAt);
  expect(await runs()).toHaveLength(2);
}, 240_000);

async function stopsMidMove(bot: { id: string }, route: string): Promise<() => void> {
  const letThrough = wireTo(desktopF).hold((asked) => asked.route === route);
  lettingThrough.push(letThrough);
  const earlier = wireTo(desktopF).passed.filter((asked) => asked.route === route).length;
  await startMove(bot);
  await expect.poll(() => wireTo(desktopF).passed.filter((asked) => asked.route === route).length, POLL).toBeGreaterThan(earlier);
  await desktopF.stop();
  return letThrough;
}

it.each([["while it is copied", "bot-move-part", "Dunlin"], ["as it is handed over", "bot-move-done", "Curlew"]])("a new device that goes away for good %s ends the move, and the bot works on where it was", async (_when, route, name) => {
  const bot = await botWithItsThings(name);
  await stopsMidMove(bot, route);
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");
  expect((await botOn(laptopC, bot.id)).movedTo).toBeUndefined();
  expect(await routineOn(laptopC, bot.id)).toEqual([true]);
  expect(await waitsOn(laptopC, bot.id)).toEqual(["lunch"]);
  expect((await heard(laptopC, bot.id)).filter((body) => body.includes(`${name} didn't move to desktop-f and is still on laptop-c.`))).toHaveLength(1);
  writeFileSync(laptopC.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "still", match: ["Still there"], reply: "Still here.", steps: [] }] } }));
  await ok(laptopC, "POST", `bots/${bot.id}/messages`, { text: "Still there?" });
  await expect.poll(async () => ((await ok(laptopC, "GET", `threads/${bot.threadId}/messages?limit=100`)).messages as any[]).map((message) => message.text), POLL).toContain("Still here.");
  await desktopF.start();
}, 180_000);

it.each([["while it is copied", "bot-move-part", "Godwit"], ["as it is handed over", "bot-move-done", "Knot"]])("a restart of the new device %s leaves the bot working in one place", async (_when, route, name) => {
  const bot = await botWithItsThings(name);
  const letThrough = await stopsMidMove(bot, route);
  await desktopF.start();
  letThrough();
  await expect.poll(() => moveState(bot.id), POLL).toMatch(/^(?:moved|failed)$/u);
  await expect.poll(() => livesOn(bot.id), POLL).toHaveLength(1);
  const [host] = await livesOn(bot.id);
  const [there, other] = host === "laptop-c" ? [laptopC, desktopF] : [desktopF, laptopC];
  await expect.poll(() => routineOn(there, bot.id), POLL).toEqual([true]);
  expect(await waitsOn(there, bot.id)).toEqual(["lunch"]);
  await expect.poll(() => botOn(other, bot.id), POLL).toBeUndefined();
  expect(await routineOn(other, bot.id)).toEqual([]);
  expect(await waitsOn(other, bot.id)).toEqual([]);
}, 180_000);

it("only a lost answer does not stop the move", async () => {
  const bot = await botWithItsThings("Siskin");
  const answers = wireTo(desktopF).replaceAnswer(({ route }) => route === "bot-move-done", { status: 504, error: "Too slow." });
  lettingThrough.push(answers);
  await startMove(bot);
  await expect.poll(() => wireTo(desktopF).passed.filter(({ route }) => route === "bot-move-done").length, POLL).toBeGreaterThan(1);
  answers();
  await expect.poll(() => moveState(bot.id), POLL).toBe("moved");
  expect(await livesOn(bot.id)).toEqual(["desktop-f"]);
  expect(await waitsOn(desktopF, bot.id)).toEqual(["lunch"]);
  expect(await routineOn(desktopF, bot.id)).toEqual([true]);
}, 120_000);

it("once handed over the bot lives nowhere twice: the old copy is set aside, through a restart, until the new device says it goes on", async () => {
  const bot = await botWithItsThings("Wren");
  const back = gone(desktopF, ["bot-move-live"]);
  await startMove(bot);
  await expect.poll(() => botOn(laptopC, bot.id), POLL).toBeUndefined();
  await laptopC.stop();
  await laptopC.start();
  expect(await livesOn(bot.id)).toEqual([]);
  expect(await routineOn(laptopC, bot.id)).toEqual([]);
  expect(await waitsOn(laptopC, bot.id)).toEqual([]);
  expect(await routineOn(desktopF, bot.id)).toEqual([false]);

  await expect.poll(() => asideOn(laptopC, "Wren").length, POLL).toBe(1);
  const [folder] = asideOn(laptopC, "Wren") as [string];
  expect(folder).toContain("Wren");
  expect(readFileSync(join(folder, "workspaces", bot.id, "plan.txt"), "utf8")).toBe("dig");
  const chats = JSON.parse(readFileSync(join(folder, "chats.json"), "utf8")) as Array<{ messages: any[] }>;
  expect(chats.flatMap(({ messages }) => messages.map((message) => message.text))).toContain("Wait for lunch");
  await expect.poll(async () => (await heard(laptopC, bot.id)).find((body) => body.startsWith("desktop-f hasn't confirmed yet that Wren started there.")), POLL).toContain(folder);
  expect((await api(laptopC, "PATCH", `bots/${bot.id}`, { name: "Renamed" })).status).toBe(409);

  const unreadable = join(laptopC.dataDir, "set-aside-bots", "An old copy");
  mkdirSync(unreadable);
  writeFileSync(join(unreadable, "not-needed-since.json"), "{");
  back();
  await expect.poll(() => livesOn(bot.id), POLL).toEqual(["desktop-f"]);
  await expect.poll(() => heard(laptopC, bot.id), POLL).toContain("Wren started on desktop-f.");
  const confirmed = join(folder, "not-needed-since.json");
  const daysAgo = (days: number) => writeFileSync(confirmed, String(Date.now() - days * 86_400_000));
  expect(Date.now() - Number(readFileSync(confirmed, "utf8"))).toBeLessThan(POLL.timeout);
  daysAgo(29);
  await new Promise((resolve) => setTimeout(resolve, 8_000));
  expect(readFileSync(join(folder, "workspaces", bot.id, "plan.txt"), "utf8")).toBe("dig");
  daysAgo(31);
  await expect.poll(() => asideOn(laptopC, "Wren"), POLL).toEqual([]);
  expect(existsSync(unreadable)).toBe(true);
  expect(await routineOn(desktopF, bot.id)).toEqual([true]);
  expect(await waitsOn(desktopF, bot.id)).toEqual(["lunch"]);
  expect(readFileSync(join(desktopF.dataDir, "workspaces", bot.id, "plan.txt"), "utf8")).toBe("dig");
}, 240_000);

it("keeps the set-aside copy and says where it is when the new device lost the bot, and a copy left there is no bot", async () => {
  const bot = await botWithItsThings("Finch");
  const back = gone(desktopF, ["bot-move-live"]);
  await startMove(bot);
  await expect.poll(() => botOn(laptopC, bot.id), POLL).toBeUndefined();
  await desktopF.stop();
  rmSync(join(desktopF.dataDir, "device-moves-in.json"));
  await desktopF.start();
  back();
  await expect.poll(() => moveState(bot.id), POLL).toBe("failed");
  const [folder] = asideOn(laptopC, "Finch") as [string];
  expect((await heard(laptopC, bot.id)).filter((body) => body.startsWith("Finch was handed over to desktop-f, but isn't there any more.") && body.includes(folder))).toHaveLength(1);
  await laptopC.stop();
  await laptopC.start();
  expect(await botOn(laptopC, bot.id)).toBeUndefined();
  expect((await api(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id })).status).toBe(404);
  expect(asideOn(laptopC, "Finch")).toEqual([folder]);
  expect(existsSync(join(folder, "not-needed-since.json"))).toBe(false);
}, 240_000);
