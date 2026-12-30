import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { openSse } from "./testing/sse.ts";

const OWN_ONLY = { [OWN_ONLY_HEADER]: "1" };
const POLL = { timeout: 60_000, interval: 250 };

let linked: LinkedServers;
let deskA: LinkedServer;
let laptopC: LinkedServer;
let desktopF: LinkedServer;

async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}/api/${path}`, { method, headers: { ...headers, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
async function ok(...asked: Parameters<typeof api>): Promise<any> {
  const answer = await api(...asked);
  expect(answer.status, `${asked[1]} ${asked[2]}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
}

const LISTS = ["routines", "waits", "webhooks"] as const;
const listed = async (server: LinkedServer, list: (typeof LISTS)[number], botId: string) =>
  ((await ok(server, "GET", list))[list] as any[]).filter((row) => row.botId === botId).map((row) => row.name ?? row.label);
const listedEverywhere = (botId: string) => Promise.all(linked.servers.flatMap((server) => LISTS.map(async (list) => `${server.host} ${list}: ${(await listed(server, list, botId)).join(", ")}`)));

beforeAll(async () => {
  linked = await launchLinkedServers(["desk-a", "laptop-c", "desktop-f"], { scripted: true, wires: true });
  [deskA, laptopC, desktopF] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  await ok(deskA, "PUT", "home", { home: deskA.id });
}, 120_000);

afterAll(async () => { await linked?.close(); }, 60_000);

describe.skipIf(process.platform === "win32")("moving a bot from a device it is not on", () => {
  it("names what stays, takes the answer back, and lists its routine, wait and webhook once on every device all along", async () => {
    const { bot } = await ok(laptopC, "POST", "bots", { name: "Kestrel" });
    await ok(laptopC, "POST", "routines", { name: "Morning note", prompt: "Say good morning.", botId: bot.id, enabled: true, schedule: { type: "daily", time: "09:00", weekdays: [0, 1, 2, 3, 4, 5, 6], timezone: "UTC" } });
    await ok(laptopC, "POST", "webhooks", { name: "Sales form", prompt: "Read it.", botId: bot.id });
    writeFileSync(laptopC.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "wait", match: ["Remind me"], steps: [{ tool: "wait_until", arguments: { label: "lunch", kind: "time", minutes: 600, follow_up: "Say it is lunch." } }], reply: "Done." }] } }));
    await ok(laptopC, "POST", `bots/${bot.id}/messages`, { text: "Remind me about lunch." });
    const once = linked.servers.flatMap(({ host }) => [`${host} routines: Morning note`, `${host} waits: lunch`, `${host} webhooks: Sales form`]);
    await expect.poll(() => listedEverywhere(bot.id), POLL).toEqual(once);

    const moved = async (to: LinkedServer, confirm?: string) => {
      const atFullSpeed = linked.wires[linked.servers.indexOf(to)]!.slowDown(({ path }) => LISTS.some((list) => path === `/api/${list}`), 600);
      const start = await api(deskA, "POST", `device-moves/${bot.id}`, { deviceId: to.id, confirm });
      expect(start, JSON.stringify(start.body)).toMatchObject({ status: 202, body: { move: { state: "moving", device: { id: to.id } } } });
      const seen: string[][] = [];
      for (let state = "moving"; state === "moving";) {
        seen.push(await listedEverywhere(bot.id));
        state = (await ok(deskA, "GET", `device-moves/${bot.id}`)).move?.state;
      }
      expect((await ok(deskA, "GET", `device-moves/${bot.id}`)).move).toEqual({ state: "moved", device: { id: to.id, name: to.host } });
      for (let more = 0; more < 5; more++) seen.push(await listedEverywhere(bot.id));
      for (const lists of seen) expect(lists).toEqual(once);
      atFullSpeed();
      const { bots } = await ok(to, "GET", "bots?messages=0", undefined, OWN_ONLY);
      expect((bots as any[]).some((one) => one.id === bot.id)).toBe(true);
      await expect.poll(async () => ((await ok(deskA, "GET", "bots?messages=0")).bots as any[]).find((one) => one.id === bot.id)?.device?.id, POLL).toBe(to.id);
    };

    const own = await api(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id });
    expect(own).toMatchObject({ status: 409, body: { staysBehind: [{ kind: "webhook", names: ["Sales form"] }] } });
    expect(await api(deskA, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id })).toEqual(own);
    expect(await ok(deskA, "GET", `device-moves/${bot.id}/plan?deviceId=${desktopF.id}`)).toEqual({ staysBehind: own.body.staysBehind, confirm: own.body.confirm });
    expect((await api(deskA, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id, confirm: "0".repeat(32) })).status).toBe(409);
    await moved(desktopF, own.body.confirm);
    await moved(laptopC);
  }, 240_000);
});

it("lists a moving bot's reminder and routine on every device between the old device letting go and the new one starting it, though the new one is too slow to be asked", async () => {
  const { bot } = await ok(laptopC, "POST", "bots", { name: "Dunlin" });
  await ok(laptopC, "POST", "routines", { name: "Morning note", prompt: "Say good morning.", botId: bot.id, enabled: true, schedule: { type: "daily", time: "09:00", weekdays: [1], timezone: "UTC" } });
  writeFileSync(laptopC.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "wait", match: ["Remind me"], steps: [{ tool: "wait_until", arguments: { label: "lunch", kind: "time", minutes: 600 } }], reply: "Done." }] } }));
  await ok(laptopC, "POST", `bots/${bot.id}/messages`, { text: "Remind me about lunch." });
  const everywhere = () => Promise.all(linked.servers.map(async (server) => [server.host, ...await listed(server, "waits", bot.id), ...await listed(server, "routines", bot.id)]));
  const once = linked.servers.map(({ host }) => [host, "lunch", "Morning note"]);
  await expect.poll(everywhere, POLL).toEqual(once);
  const toDesktop = linked.wires[2]!;
  toDesktop.passed.length = 0;
  const goesLive = toDesktop.hold(({ route }) => route === "bot-move-live");
  const answersInTime = toDesktop.slowDown(({ path }) => ["/api/waits", "/api/routines"].includes(path?.split("?")[0] ?? ""), 3_000);
  try {
    await ok(deskA, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id });
    await expect.poll(() => toDesktop.passed.some(({ route }) => route === "bot-move-live"), POLL).toBe(true);
    for (let look = 0; look < 5; look++) expect(await everywhere()).toEqual(once);
  } finally {
    answersInTime();
    goesLive();
  }
  await expect.poll(async () => (await ok(deskA, "GET", `device-moves/${bot.id}`)).move?.state, POLL).toBe("moved");
  expect(await everywhere()).toEqual(once);
}, 180_000);

it("cancels a bot's reminder from Home right after the bot moved between two other devices", async () => {
  const { bot } = await ok(laptopC, "POST", "bots", { name: "Plover" });
  writeFileSync(laptopC.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "wait", match: ["Remind me"], steps: [{ tool: "wait_until", arguments: { label: "lunch", kind: "time", minutes: 600 } }], reply: "Done." }] } }));
  await ok(laptopC, "POST", `bots/${bot.id}/messages`, { text: "Remind me about lunch." });
  const onHome = async () => ((await ok(deskA, "GET", "waits")).waits as any[]).filter((wait) => wait.botId === bot.id);
  await expect.poll(async () => (await onHome()).length, POLL).toBe(1);
  const [{ id }] = await onHome();
  await expect.poll(async () => ((await ok(laptopC, "GET", "bots?messages=0")).bots as any[]).find((one) => one.id === bot.id).busy, POLL).toBeFalsy();
  await ok(deskA, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id });
  await expect.poll(async () => (await ok(deskA, "GET", `device-moves/${bot.id}`)).move?.state, POLL).toBe("moved");
  expect(await api(deskA, "POST", `waits/${id}/cancel`)).toEqual({ status: 200, body: { ok: true } });
  expect(await Promise.all(linked.servers.map((server) => listed(server, "waits", bot.id)))).toEqual([[], [], []]);
}, 180_000);

it.each([["cancels it", "is slow to list its reminders", false], ["says that it is not cancelled, and why", "is off", true]])("%s, asked to cancel a bot's reminder right after a move while the old device is slow and the new one %s", async (_does, _how, isOff) => {
  const { bot } = await ok(laptopC, "POST", "bots", { name: "Whimbrel" });
  writeFileSync(laptopC.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "wait", match: ["Remind me"], steps: [{ tool: "wait_until", arguments: { label: "lunch", kind: "time", minutes: 600 } }], reply: "Done." }] } }));
  await ok(laptopC, "POST", `bots/${bot.id}/messages`, { text: "Remind me about lunch." });
  const waitsOf = async (server: LinkedServer, headers = {}) => ((await ok(server, "GET", "waits", undefined, headers)).waits as any[]).filter((wait) => wait.botId === bot.id);
  await expect.poll(async () => (await waitsOf(deskA)).length, POLL).toBe(1);
  const [{ id }] = await waitsOf(deskA);
  await expect.poll(async () => ((await ok(laptopC, "GET", "bots?messages=0")).bots as any[]).find((one) => one.id === bot.id).busy, POLL).toBeFalsy();
  const [, toLaptop, toDesktop] = linked.wires;
  const fromHome = (from?: string) => from === deskA.address;
  const heard = [toLaptop, toDesktop].flatMap((wire) => [
    wire!.hold(({ route, from }) => route === "app-events" && fromHome(from)),
    wire!.slowDown(({ route, path, from }) => route.startsWith("app-") && path?.split("?")[0] === "/api/waits" && fromHome(from), 3_000),
  ]);
  let answer: Awaited<ReturnType<typeof api>> | undefined;
  try {
    await ok(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id });
    await expect.poll(async () => (await ok(laptopC, "GET", `device-moves/${bot.id}`)).move?.state, POLL).toBe("moved");
    await expect.poll(async () => ((await ok(deskA, "GET", "bots?messages=0")).bots as any[]).find((one) => one.id === bot.id)?.device?.id, POLL).toBe(desktopF.id);
    if (isOff) await desktopF.stop();
    await expect.poll(async () => {
      answer = await api(deskA, "POST", `waits/${id}/cancel`);
      return JSON.stringify(answer.body);
    }, POLL).not.toMatch(/may or may not have gone through/);
  } finally {
    for (const answersAgain of heard) answersAgain();
    if (isOff) await desktopF.start();
  }
  expect(answer).toEqual(isOff
    ? { status: 503, body: { error: expect.stringMatching(/^desktop-f is offline .*, so nothing was changed\.$/) } }
    : { status: 200, body: { ok: true } });
  expect(await waitsOf(desktopF, OWN_ONLY)).toHaveLength(isOff ? 1 : 0);
}, 180_000);

it("keeps a moving bot in every list, its chat readable and open, however late either device tells Home", async () => {
  const { bot } = await ok(laptopC, "POST", "bots", { name: "Wren" });
  const ids = async (server: LinkedServer) => ((await ok(server, "GET", "bots?messages=0")).bots as any[]).map((one) => one.id);
  await expect.poll(async () => (await Promise.all(linked.servers.map(ids))).every((all) => all.includes(bot.id)), POLL).toBe(true);
  const streams = await Promise.all(linked.servers.map((server) => openSse(`${server.url}/api/events`)));
  const [toHome, , toDesktop] = linked.wires;
  const writesOf = (device: LinkedServer) => toHome!.hold(({ route, from }) => route === "index-write" && from === device.address);
  const lost: string[] = [];
  const look = async (when: string) => {
    for (const server of linked.servers) {
      if (!(await ids(server)).includes(bot.id)) lost.push(`${server.host} does not list it ${when}`);
      for (const [what, path] of [["skills", `bots/${bot.id}/skills`], ["messages", `threads/${bot.threadId}/messages?limit=5`]]) {
        const { status } = await api(server, "GET", path!);
        if (status !== 200) lost.push(`${server.host} answers ${status} for its ${what} ${when}`);
      }
    }
  };
  const laptopTellsHome = writesOf(laptopC);
  const goesLive = toDesktop!.hold(({ route }) => route === "bot-move-live");
  let desktopTellsHome = () => {};
  toDesktop!.passed.length = 0;
  try {
    expect(await api(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id })).toMatchObject({ status: 202 });
    await expect.poll(() => toDesktop!.passed.some(({ route }) => route === "bot-move-live"), POLL).toBe(true);
    await look("before the old device told Home");

    laptopTellsHome();
    const { bot: other } = await ok(laptopC, "POST", "bots", { name: "Finch" });
    await expect.poll(() => ids(deskA), POLL).toContain(other.id);
    await look("before the bot is live");

    const { bot: newcomer } = await ok(desktopF, "POST", "bots", { name: "Robin" });
    await expect.poll(() => ids(deskA), POLL).toContain(newcomer.id);
    await look("after another change on the new device");

    desktopTellsHome = writesOf(desktopF);
    goesLive();
    await expect.poll(async () => (await ok(laptopC, "GET", `device-moves/${bot.id}`)).move?.state, POLL).toBe("moved");
    await look("before the new device told Home");

    desktopTellsHome();
    await expect.poll(async () => ((await ok(deskA, "GET", "bots?messages=0")).bots as any[]).find((one) => one.id === bot.id), POLL).toMatchObject({ device: { id: desktopF.id } });
    await expect.poll(async () => ((await ok(deskA, "GET", "bots?messages=0")).bots as any[]).find((one) => one.id === bot.id)?.movedTo, POLL).toBeUndefined();
    await look("after the move");
    streams.forEach(({ frames }, at) => { if (frames.some((frame) => frame.kind === "bot.deleted" && frame.botId === bot.id)) lost.push(`${linked.servers[at]!.host} tells its app that it was deleted`); });
    expect(lost).toEqual([]);

    await ok(desktopF, "DELETE", `bots/${bot.id}`);
    await expect.poll(async () => (await Promise.all(linked.servers.map(ids))).some((all) => all.includes(bot.id)), POLL).toBe(false);
  } finally {
    for (const release of [laptopTellsHome, goesLive, desktopTellsHome]) release();
    for (const stream of streams) stream.close();
  }
}, 180_000);

it("takes a message from a device that runs one of its threads and has not read yet that the bot moved", async () => {
  const { bot } = await ok(laptopC, "POST", "bots", { name: "Avocet" });
  await ok(laptopC, "POST", `bots/${bot.id}/device-threads`, { device: "desk-a", threadId: bot.threadId, message: "Count the reeds." });
  await expect.poll(async () => ((await ok(deskA, "GET", "bots?messages=0")).bots as any[]).find((one) => one.id === bot.id)?.tasks?.some((task: any) => task.hostedOn === deskA.id && !task.busy), POLL).toBe(true);
  const hearsOfTheMove = [linked.wires[0]!.hold(({ route }) => route === "index-write"), ...linked.wires.slice(1).map((wire) => wire.hold(({ route, from }) => route === "app-events" && from === deskA.address))];
  try {
    expect(await api(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id })).toMatchObject({ status: 202 });
    await expect.poll(async () => (await ok(laptopC, "GET", `device-moves/${bot.id}`)).move?.state, POLL).toBe("moved");
    expect(await api(deskA, "POST", `bots/${bot.id}/messages`, { text: "How many reeds?" })).toMatchObject({ status: 202 });
    await expect.poll(async () => ((await ok(desktopF, "GET", `threads/${bot.threadId}/messages?limit=20`)).messages as any[]).some(({ text }) => text === "How many reeds?"), POLL).toBe(true);
  } finally {
    for (const release of hearsOfTheMove) release();
  }
}, 180_000);

it("does not bring back a bot deleted on its new device when the old device tells Home of the move late", async () => {
  const { bot } = await ok(laptopC, "POST", "bots", { name: "Dipper" });
  const atHome = async (id: string) => ((await ok(deskA, "GET", "bots?messages=0")).bots as any[]).find((one) => one.id === id)?.device?.id;
  await expect.poll(() => atHome(bot.id), POLL).toBe(laptopC.id);
  const toHome = linked.wires[0]!;
  const byLaptop = ({ route, from }: { route: string; from?: string }) => route === "index-write" && from === laptopC.address;
  const laptopTellsHome = toHome.hold(byLaptop);
  try {
    expect(await api(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id })).toMatchObject({ status: 202 });
    await expect.poll(async () => (await ok(laptopC, "GET", `device-moves/${bot.id}`)).move?.state, POLL).toBe("moved");
    const sentBeforeItLeft = toHome.passed.length;
    await expect.poll(() => toHome.passed.slice(sentBeforeItLeft).some(byLaptop), POLL).toBe(true);
    await expect.poll(() => atHome(bot.id), POLL).toBe(desktopF.id);
    await ok(desktopF, "DELETE", `bots/${bot.id}`);
    await expect.poll(() => atHome(bot.id), POLL).toBeUndefined();
  } finally {
    laptopTellsHome();
  }
  const { bot: next } = await ok(laptopC, "POST", "bots", { name: "Told after it" });
  await expect.poll(() => atHome(next.id), POLL).toBe(laptopC.id);
  expect(await atHome(bot.id)).toBeUndefined();
}, 180_000);

it("finds a bot that moved on from a device that is off now, though Home still lists it there", async () => {
  const { bot } = await ok(deskA, "POST", "bots", { name: "Plover" });
  const rowAtHome = async () => ((await ok(deskA, "GET", "bots?messages=0")).bots as any[]).find((one) => one.id === bot.id);
  const move = async (from: LinkedServer, to: LinkedServer) => {
    expect(await api(from, "POST", `device-moves/${bot.id}`, { deviceId: to.id })).toMatchObject({ status: 202 });
    await expect.poll(async () => (await ok(from, "GET", `device-moves/${bot.id}`)).move?.state, POLL).toBe("moved");
  };
  await move(deskA, laptopC);
  await expect.poll(rowAtHome, POLL).toMatchObject({ device: { id: laptopC.id }, deviceOffline: false });
  const [toHome, , toDesktop] = linked.wires;
  const listens = ({ route, from }: { route: string; from?: string }) => route === "app-events" && from === deskA.address;
  const homeHearsNothing = [toHome!.hold(({ route }) => route === "index-write"), toDesktop!.hold(listens)];
  try {
    toDesktop!.passed.length = 0;
    await ok(desktopF, "POST", "bots", { name: "Ends the poll under way" });
    await expect.poll(() => toDesktop!.passed.some(listens), POLL).toBe(true);
    await move(laptopC, desktopF);
    await laptopC.stop();
    await expect.poll(rowAtHome, POLL).toMatchObject({ device: { id: laptopC.id }, deviceOffline: true });
    expect(await api(deskA, "POST", `bots/${bot.id}/messages`, { text: "Are you there?" })).toMatchObject({ status: 202 });
    expect(await api(deskA, "GET", `bots/${bot.id}/skills`)).toMatchObject({ status: 200 });
    const { messages } = await ok(deskA, "GET", `threads/${bot.threadId}/messages?limit=20`);
    expect((messages as any[]).map((message) => message.text)).toContain("Are you there?");
  } finally {
    for (const release of homeHearsNothing) release();
    await laptopC.start();
  }
}, 180_000);
