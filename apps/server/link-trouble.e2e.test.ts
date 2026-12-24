import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { appTraffic, type LinkRequest, type LinkWire } from "./testing/link-wire.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { openSse } from "./testing/sse.ts";

const POLL = { timeout: 20_000, interval: 250 };
const AT_ONCE_MS = 1_500;
const NAMES_IT_WITHIN_MS = 4_000;
const DID_NOT_ANSWER = "laptop-c did not answer, so this may or may not have gone through. Check before trying again.";
interface Bot { id: string; threadId: string; name: string }

let linked: LinkedServers;
let home: LinkedServer;
let laptop: LinkedServer;
let toLaptop: LinkWire;
let writer: Bot;
let scout: Bot;

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}
async function timed<T>(work: Promise<T>): Promise<{ answer: T; ms: number }> {
  const from = performance.now();
  const answer = await work;
  return { answer, ms: performance.now() - from };
}
const on = (server: LinkedServer, path: string) => `${path}${path.includes("?") ? "&" : "?"}onDevice=${server.id}`;
const once = (bot: Bot, name: string) => ({ name, prompt: "Hi", botId: bot.id, schedule: { type: "once", at: Date.now() + 3_600_000 } });
const names = (rows: Array<{ name: string }>) => rows.map((row) => row.name);
const routinesOn = async (server: LinkedServer) => names((await api(server, "GET", on(server, "routines"))).routines);
const sectionOf = async (server: LinkedServer, bot: Bot) => (await api(server, "GET", on(server, "bots?messages=0"))).bots.find((one: Bot) => one.id === bot.id).section;
const missingLaptop = () => [{ id: laptop.id, name: "laptop-c" }];

beforeAll(async () => {
  linked = await launchLinkedServers(["home-a", "laptop-c"], { wires: true });
  [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  toLaptop = linked.wires[1]!;
  await api(home, "PUT", "home", { home: home.id });
  writer = (await api(home, "POST", "bots", { name: "Writer" })).bot;
  scout = (await api(laptop, "POST", "bots", { name: "Scout" })).bot;
  await vi.waitFor(async () => { if (!(await api(home, "GET", "bots?messages=0")).bots.some((bot: Bot) => bot.id === scout.id)) throw new Error("Home does not list the laptop's bot yet"); }, POLL);
}, 120_000);

afterAll(async () => { await linked?.close(); }, 60_000);

describe("a connected device that does not answer", () => {
  it("opens the app at once with the rows last known, then sends an update when the device answers", async () => {
    await api(home, "POST", "routines", once(scout, "Known"));
    expect(names((await api(home, "GET", "routines")).routines)).toContain("Known");
    const live = await openSse(`${home.url}/api/events`);
    const release = toLaptop.hold(appTraffic);
    try {
      await api(laptop, "POST", "routines", once(scout, "Made meanwhile"));
      const { answer, ms } = await timed(api(home, "GET", "boot?messages=0"));
      expect(ms).toBeLessThan(AT_ONCE_MS);
      expect(names(answer.routines.routines)).toContain("Known");
      await expect.poll(async () => (await api(home, "GET", "routines")).missingDevices, POLL).toEqual(missingLaptop());
      await live.until((frame) => frame.kind === "lists.stale" && frame.relayedFrom === laptop.id);
      for (const path of ["routines", "waits", "webhooks", "inbox", "notifications"]) {
        const read = await timed(api(home, "GET", path));
        expect(read.answer.missingDevices, path).toEqual(missingLaptop());
        expect(read.ms, path).toBeLessThan(AT_ONCE_MS);
      }
      live.frames.length = 0;
      release();
      await live.until((frame) => frame.kind === "lists.stale" && frame.relayedFrom === laptop.id, 40_000);
      await expect.poll(async () => api(home, "GET", "routines"), POLL).toMatchObject({ missingDevices: [], routines: expect.arrayContaining([expect.objectContaining({ name: "Made meanwhile" })]) });
    } finally {
      release();
      live.close();
    }
  }, 90_000);

  it("has the app read its chats again when it could not be heard while a bot there answered", async () => {
    const isListening = ({ route }: LinkRequest) => route === "app-events";
    const said = async (server: LinkedServer) => (await api(server, "GET", `threads/${scout.threadId}/messages?limit=200`)).messages as Array<{ id: string; role: string; kind: string }>;
    const live = await openSse(`${home.url}/api/events`);
    const release = toLaptop.answerInstead(isListening, { status: 503, error: "Not now." });
    try {
      toLaptop.passed.length = 0;
      await expect.poll(() => toLaptop.passed.some((sent) => isListening(sent) && sent.ended), POLL).toBe(true);
      const before = new Set((await said(laptop)).map(({ id }) => id));
      expect((await api(laptop, "POST", `bots/${scout.id}/messages`, { text: "Said unheard", threadId: scout.threadId })).status).toBeLessThan(300);
      const answer = await vi.waitFor(async () => {
        const found = (await said(laptop)).find(({ id, role, kind }) => !before.has(id) && role === "bot" && kind === "text");
        if (!found) throw new Error("Scout has not answered yet");
        return found;
      }, POLL);
      live.frames.length = 0;
      release();
      await live.until((frame) => (frame.kind === "lists.stale" && frame.chats) || (frame.kind === "message" && frame.message.id === answer.id));
      expect((await said(home)).map(({ id }) => id)).toContain(answer.id);
    } finally {
      release();
      live.close();
    }
  }, 60_000);

  it("is named by every other merged read within seconds", async () => {
    const release = toLaptop.hold(appTraffic);
    try {
      const reads = await Promise.all(["usage", "usage/battery", "usage/daily?days=7&tz=0", "usage/traces", "search?q=walrus", "storage/bot-files", "connectors/account-choices"].map(async (path) => ({ path, ...await timed(api(home, "GET", path)) })));
      for (const { path, answer, ms } of reads) {
        expect(answer, path).toMatchObject({ status: 200, missingDevices: missingLaptop() });
        expect(ms, path).toBeLessThan(NAMES_IT_WITHIN_MS);
      }
    } finally {
      release();
    }
  }, 60_000);

  it("keeps its last part of the usage and the bots' files, marked as from before, and is left out for who does not ask for that", async () => {
    const folder = join(laptop.dataDir, "task-workspaces", scout.id, "kept-chat");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "notes.txt"), "x");
    for (const text of ["First run", "Second run"]) {
      await api(laptop, "POST", `bots/${scout.id}/messages`, { text, threadId: scout.threadId });
      await expect.poll(async () => (await api(laptop, "GET", on(laptop, "usage/traces"))).roots.map((run: { title: string; running: boolean }) => [run.title, run.running]), POLL).toContainEqual([text, false]);
    }
    const files = (how: string) => api(home, "GET", `storage/bot-files${how}`);
    const ofLaptop = ({ bots }: { bots: Array<{ botId: string; device: { name: string }; partFrom?: number }> }) => bots.filter((bot) => bot.device.name === "laptop-c").map(({ botId, partFrom }) => ({ botId, from: typeof partFrom }));
    const fromBefore = [{ ...missingLaptop()[0], partFrom: expect.any(Number) }];
    const reads = ["usage", "usage/battery", "usage/daily?days=7&tz=0", "usage/traces"].map((path) => `${path}${path.includes("?") ? "&" : "?"}read=`);
    for (const path of reads) await expect.poll(async () => (await api(home, "GET", `${path}now`)).missingDevices, { ...POLL, message: path }).toEqual([]);
    expect(ofLaptop(await files("?read=now"))).toEqual([{ botId: scout.id, from: "undefined" }]);
    expect(toLaptop.passed.filter(({ path }) => path?.startsWith("/api/storage/bot-files")).at(-1)!.path, "it need not finish measuring first").toBe("/api/storage/bot-files?read=known");
    const runs = await api(home, "GET", "usage/traces?limit=2&read=now");
    expect(runs.roots).toHaveLength(2);
    const release = toLaptop.hold(appTraffic);
    try {
      for (const path of [...reads, "storage/bot-files?read="]) {
        const known = await timed(api(home, "GET", `${path}known`));
        expect(known.answer, path).toMatchObject({ status: 200, missingDevices: [], notAskedYet: fromBefore });
        expect(known.ms, path).toBeLessThan(AT_ONCE_MS);
      }
      expect((await api(home, "GET", "usage?groupBy=model&read=known")).notAskedYet).toEqual(missingLaptop());
      expect((await api(home, "GET", "usage?read=known")).devices.map((device: { name: string }) => device.name)).toEqual(["home-a", "laptop-c"]);
      const nextRuns = await api(home, "GET", "usage/traces?offset=1&limit=1&read=now");
      expect([nextRuns.roots, nextRuns.totals, nextRuns.missingDevices]).toEqual([[runs.roots[1]], runs.totals, fromBefore]);
      const silent = await files("?read=now");
      expect([silent.missingDevices, silent.notAskedYet, ofLaptop(silent)]).toEqual([fromBefore, undefined, [{ botId: scout.id, from: "number" }]]);
      const leftOut = await files("");
      expect([leftOut.missingDevices, ofLaptop(leftOut)]).toEqual([missingLaptop(), []]);
    } finally {
      release();
      rmSync(folder, { recursive: true, force: true });
    }
  }, 60_000);

  it("still takes a change it answers after the time a list waits", async () => {
    const release = toLaptop.hold(({ method, path }) => method === "POST" && path === "/api/routines");
    const saving = api(home, "POST", "routines", once(scout, "Slowly saved"));
    setTimeout(release, 3_000);
    expect(await saving).toMatchObject({ status: 201, routine: { name: "Slowly saved" } });
  }, 60_000);
});

it("shows a change made on the other device in the merged list right after it, though that device is slow to list", async () => {
  await expect.poll(async () => (await api(home, "GET", "routines")).missingDevices, POLL).toEqual([]);
  const { routine } = await api(home, "POST", "routines", once(scout, "Before"));
  await api(home, "GET", "routines");
  const releaseFrames = toLaptop.hold(({ route }) => route === "app-events");
  const releaseLists = toLaptop.hold(({ method, path }) => method === "GET" && path === "/api/routines");
  try {
    expect((await api(home, "PATCH", `routines/${routine.id}`, { name: "After" })).status).toBe(200);
    const reading = api(home, "GET", "routines");
    setTimeout(releaseLists, 700);
    expect(names((await reading).routines)).toEqual(expect.arrayContaining(["After"]));
    expect((await api(home, "DELETE", `routines/${routine.id}`)).status).toBe(200);
    expect(names((await api(home, "GET", "routines")).routines)).not.toContain("After");
  } finally {
    releaseLists();
    releaseFrames();
  }
}, 60_000);

it("says a change may have gone through when the app there drops its answer", async () => {
  const release = toLaptop.replaceAnswer(({ method, path }) => method === "POST" && path === "/api/routines", { status: 502, error: "This device's app did not answer." });
  try {
    expect(await api(home, "POST", "routines", once(scout, "Answer lost"))).toEqual({ status: 503, error: DID_NOT_ANSWER });
  } finally {
    release();
  }
  expect(await routinesOn(laptop)).toContain("Answer lost");
});

describe("a connected device that does not answer a check", () => {
  const shown = async () => (await api(home, "GET", "devices")).devices.find((device: { id: string }) => device.id === laptop.id);
  const isCheck = ({ route }: LinkRequest) => route === "identity";
  const missed = () => toLaptop.passed.filter((sent) => isCheck(sent) && sent.ended).length;

  it("stays connected when it misses one, and takes a change sent meanwhile", async () => {
    await expect.poll(async () => (await shown()).online, POLL).toBe(true);
    toLaptop.passed.length = 0;
    const release = toLaptop.hold(isCheck);
    try {
      await expect.poll(() => toLaptop.passed.some(isCheck), POLL).toBe(true);
      const saving = api(home, "POST", "routines", once(scout, "Sent while busy"));
      await expect.poll(missed, POLL).toBeGreaterThan(0);
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(await shown()).toMatchObject({ online: true });
      expect(await shown()).not.toHaveProperty("unreachablePort");
      release();
      expect(await saving).toMatchObject({ status: 201, routine: { name: "Sent while busy" } });
    } finally {
      release();
    }
  }, 60_000);

  it("counts as away when it misses the next one too, and is back with its first answer", async () => {
    const release = toLaptop.hold(isCheck);
    try {
      await expect.poll(async () => (await shown()).online, POLL).toBe(false);
      expect(await shown()).toMatchObject({ unreachablePort: linked.linkPort });
    } finally {
      release();
    }
    await expect.poll(async () => (await shown()).online, POLL).toBe(true);
  }, 60_000);
});

describe("a section for bots of two devices", () => {
  const inBoth = () => [writer.id, scout.id];
  const isSave = ({ method, path }: LinkRequest) => method === "POST" && path === "/api/sidebar-sections";
  const firstSave = () => { let saves = 0; return (sent: LinkRequest) => isSave(sent) && ++saves === 1; };

  it("is not made anywhere when the other device refuses", async () => {
    const release = toLaptop.answerInstead(isSave, { status: 409, error: "Busy with an update." });
    try {
      expect(await api(home, "POST", "sidebar-sections", { name: "Refused", botIds: inBoth() })).toEqual({ status: 409, error: "laptop-c could not do this: Busy with an update. Nothing was changed." });
    } finally {
      release();
    }
    expect([await sectionOf(home, writer), await sectionOf(laptop, scout)]).toEqual([undefined, undefined]);
    expect((await api(home, "GET", "sidebar-sections")).sections).not.toContain("Refused");
  });

  it("is not started when a bot in it is on no linked device, or this device would refuse its part", async () => {
    await api(laptop, "POST", "sidebar-sections", { name: "Field", botIds: [scout.id] });
    toLaptop.passed.length = 0;
    expect(await api(home, "POST", "sidebar-sections", { name: "Undone", botIds: [...inBoth(), "no-such-bot"] })).toEqual({ status: 404, error: "No linked device has this bot, so nothing was changed." });
    expect(await api(home, "PUT", "sidebar-sections?section=Field", { addBotIds: [], removeBotIds: inBoth() })).toMatchObject({ status: 409, error: expect.stringMatching(/^home-a could not do this: .* Nothing was changed\.$/) });
    expect(toLaptop.passed.filter(isSave)).toEqual([]);
    expect(await sectionOf(laptop, scout)).toBe("Field");
  });

  it("is undone when the other device fails halfway", async () => {
    const release = toLaptop.replaceAnswer(firstSave(), { status: 500, error: "Disk full." });
    try {
      expect(await api(home, "POST", "sidebar-sections", { name: "Undone", botIds: inBoth() })).toEqual({ status: 500, error: "laptop-c could not do this: Disk full. Nothing was changed." });
    } finally {
      release();
    }
    expect([await sectionOf(home, writer), await sectionOf(laptop, scout)]).toEqual([undefined, "Field"]);
    expect((await api(home, "GET", "sidebar-sections")).sections).not.toContain("Undone");
  });

  it("keeps what someone changed while it was being undone, and says so", async () => {
    const release = [toLaptop.replaceAnswer(firstSave(), { status: 500, error: "Disk full." }), toLaptop.hold(isSave)];
    try {
      toLaptop.passed.length = 0;
      const refused = api(home, "POST", "sidebar-sections", { name: "Undone", botIds: inBoth() });
      await expect.poll(() => toLaptop.passed.filter(isSave).length, POLL).toBe(2);
      expect((await api(home, "PATCH", "sidebar-sections?section=Undone", { name: "Concurrent" })).status).toBe(200);
      await expect.poll(() => sectionOf(laptop, scout), POLL).toBe("Concurrent");
      for (const one of release) one();
      expect(await refused).toEqual({ status: 500, error: 'laptop-c could not do this: Disk full. The rest was undone, but Scout on laptop-c was changed meanwhile and is now in "Concurrent".' });
    } finally {
      for (const one of release) one();
    }
    expect(await sectionOf(laptop, scout)).toBe("Concurrent");
    const { sections } = await api(home, "GET", "sidebar-sections");
    expect(sections).toContain("Concurrent");
    expect(sections).not.toContain("Undone");
  });

  it("says what may have stayed changed when the undo fails too", async () => {
    const release = [toLaptop.replaceAnswer(firstSave(), { status: 500, error: "Disk full." }), toLaptop.answerInstead(isSave, { status: 500, error: "Disk full." })];
    try {
      const refused = await api(home, "POST", "sidebar-sections", { name: "Stuck", botIds: inBoth() });
      expect(refused.error).toBe('laptop-c could not do this: Disk full. Undoing the rest failed: Scout on laptop-c may now be in "Stuck" (it was in "Concurrent").');
    } finally {
      for (const one of release) one();
    }
    expect(await sectionOf(laptop, scout)).toBe("Stuck");
    await api(laptop, "POST", "sidebar-sections", { name: "", botIds: [scout.id] });
  });
});

it("refuses to export one chosen bot from a device whose app would export them all", async () => {
  const release = toLaptop.answerInstead(({ route }) => route === "app-features", { status: 404, error: "No such device link route." });
  try {
    for (const path of ["teams/export", on(laptop, "teams/export")]) expect(await api(home, "POST", path, { botIds: [scout.id] }), path).toEqual({ status: 409, error: "laptop-c runs an older version of Tako that can only export all of its bots. Update it, then export again." });
  } finally {
    release();
  }
});

describe("a request that names both a bot and a device", () => {
  it("is refused when the bot is not on that device, and changes nothing", async () => {
    const { routine } = await api(home, "POST", "routines", once(scout, "Stays put"));
    const onHome = { status: 409, error: expect.stringContaining("is on laptop-c, not on home-a, so nothing was changed.") };
    expect(await api(home, "POST", on(home, "routines"), once(scout, "Wrong device"))).toMatchObject(onHome);
    expect(await api(home, "PATCH", on(home, `routines/${routine.id}`), { name: "Renamed" })).toMatchObject(onHome);
    expect(await api(home, "PUT", on(home, "usage/caps"), { kind: "bot", id: scout.id, usd: 1 })).toMatchObject(onHome);
    expect(await api(home, "PUT", on(home, "connectors/gmail/account-choice"), { accountId: "wrong", botId: scout.id })).toMatchObject(onHome);
    expect(await api(home, "PATCH", on(laptop, `routines/${routine.id}`), { botId: writer.id })).toMatchObject({ status: 409, error: expect.stringContaining("nothing was changed") });
    expect(await routinesOn(home)).toEqual([]);
    expect(await routinesOn(laptop)).toEqual(expect.arrayContaining(["Stays put"]));
  });
});

describe("work folders one bot left on two devices", () => {
  it("are listed once per device, with a bot no device has any more, and cleaned only where asked", async () => {
    const leftover = "removed-bot";
    for (const server of [home, laptop]) for (const bot of [scout.id, leftover]) {
      const folder = join(server.dataDir, "task-workspaces", bot, "old-chat");
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "notes.txt"), server.host);
    }
    const devicesWith = async (bot: string) => (await api(home, "GET", "storage/bot-files")).bots
      .filter((one: { botId: string; chats: Array<{ chatId: string }> }) => one.botId === bot && one.chats.some((chat) => chat.chatId === "old-chat"))
      .map((one: { device: { name: string } }) => one.device.name).sort();
    expect(await devicesWith(scout.id)).toEqual(["home-a", "laptop-c"]);
    expect(await devicesWith(leftover)).toEqual(["home-a", "laptop-c"]);
    expect((await api(home, "DELETE", on(laptop, `storage/bot-files/${leftover}/old-chat`))).status).toBe(200);
    expect(await devicesWith(leftover)).toEqual(["home-a"]);
    expect((await api(home, "DELETE", on(home, `storage/bot-files/${scout.id}/old-chat`))).status).toBe(200);
    expect(await devicesWith(scout.id)).toEqual(["laptop-c"]);
  });
});

it("a request another device passed on is refused here when its bot is not here, and saves nothing", async () => {
  const passedOn = await fetch(`${home.url}/api/connectors/gmail/account-choice`, { method: "PUT", headers: { "content-type": "application/json", [OWN_ONLY_HEADER]: "1" }, body: JSON.stringify({ accountId: "stray", botId: scout.id }) });
  expect({ status: passedOn.status, ...await passedOn.json() as object }).toEqual({ status: 409, error: "This bot is on laptop-c, not on home-a, so nothing was changed." });
  expect((await api(home, "GET", on(home, "connectors/account-choices"))).bots).toEqual({});
});

it("a bot, routine and webhook just made on the other device can be changed at once, before the lists show them", async () => {
  const release = [linked.wires[0]!.hold(({ route }) => route === "index-write"), toLaptop.hold(({ route }) => route === "app-events")];
  try {
    const { bot } = await api(home, "POST", on(laptop, "bots"), { name: "Fresh" });
    expect(await api(home, "PATCH", `bots/${bot.id}`, { name: "Fresh, set up" })).toMatchObject({ status: 200 });
    expect(await api(home, "PUT", "connectors/gmail/account-choice", { accountId: "fresh-mail", botId: bot.id })).toMatchObject({ status: 200 });
    const { routine } = await api(home, "POST", "routines", once(bot, "Fresh routine"));
    expect(await api(home, "PATCH", `routines/${routine.id}`, { name: "Fresh routine, set up" })).toMatchObject({ status: 200 });
    const { webhook } = await api(home, "POST", "webhooks", { name: "Fresh hook", prompt: "Hi", botId: bot.id });
    expect(await api(home, "PATCH", `webhooks/${webhook.id}`, { name: "Fresh hook, set up" })).toMatchObject({ status: 200 });
    expect((await api(home, "GET", "bots?messages=0")).bots.map((one: Bot) => one.id)).not.toContain(bot.id);
    expect((await api(laptop, "GET", on(laptop, "bots?messages=0"))).bots.map((one: Bot) => one.name)).toContain("Fresh, set up");
  } finally {
    for (const one of release) one();
  }
});
