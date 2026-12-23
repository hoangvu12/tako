import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { SessionRegistry } from "./sessions.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const FAKE_CLI = join(SERVER_DIR, "testing", "fake-acp-cli.ts");
let BASE: string;
const posixOnly = describe.skipIf(process.platform === "win32");
const BOSS = "Boss's laptop";
const BOB = "Bob's laptop";
const CAPABILITY_KEY = "bot-visibility-fixture-capability";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

let child: ChildProcess;
let home: string;
let log = "";
const tokens: Record<string, string> = {};

const headers = (as?: string, json = true) => ({
  ...(json ? { "content-type": "application/json" } : {}),
  ...(as ? { authorization: `Bearer ${tokens[as]}` } : {}),
});
const api = async (method: string, path: string, body?: unknown, as?: string): Promise<{ status: number; body: any }> => {
  const res = await fetch(`${BASE}${path}`, { method, headers: headers(as, body !== undefined), body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
const status = async (method: string, path: string, as?: string, body?: unknown) => (await api(method, path, body, as)).status;

async function start() {
  const port = await freePortBlock([0, 1]);
  BASE = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["--import", pathToFileURL(join(SERVER_DIR, "testing", "hold-search-result.ts")).href, join(SERVER_DIR, "index.ts")], {
    cwd: join(SERVER_DIR, "..", ".."),
    env: {
      DUSK_DISABLE_MODEL_CATALOG_FETCH: "1",
      ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      HOME: home, USERPROFILE: home, DUSK_PORT: String(port), DUSK_WEBHOOK_PORT: String(port + 1),
      DUSK_TEST_INTERNAL_CAPABILITY_KEY: CAPABILITY_KEY, DUSK_BOT_SHARING: "on",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout!.on("data", (c) => (log += c));
  child.stderr!.on("data", (c) => (log += c));
  const deadline = Date.now() + 20_000;
  for (;;) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
    }
    if (Date.now() > deadline) throw new Error(`server never came up:\n${log}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

async function waitFor<T>(read: () => Promise<T | null | undefined> | T | null | undefined, ms = 30_000): Promise<T | null> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) return null;
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** `lastEventId` resumes from a cursor the way a browser's EventSource does. */
function openStream(as: string, lastEventId?: string) {
  const controller = new AbortController();
  const frames: any[] = [];
  const state: { hello: any; ended: boolean; cursor?: string } = { hello: null, ended: false };
  void (async () => {
    try {
      const res = await fetch(`${BASE}/api/events`, {
        headers: { ...headers(as, false), ...(lastEventId ? { "last-event-id": lastEventId } : {}) },
        signal: controller.signal,
      });
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let end: number;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const chunk = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          for (const line of chunk.split("\n")) {
            if (line.startsWith("id: ")) state.cursor = line.slice(4);
            if (!line.startsWith("data: ")) continue;
            const frame = JSON.parse(line.slice(6));
            if (frame.kind === "hello") {
              state.hello = frame;
              state.cursor = frame.cursor;
            } else if (frame.kind !== "ping") frames.push(frame);
          }
        }
      }
      state.ended = true;
    } catch {
    }
  })();
  return { frames, state, ready: () => waitFor(() => state.hello, 10_000), close: () => controller.abort() };
}

const ids = { pub: "", pubSeat: "", pubThread: "", hr: "", hrSeat: "", hrThread: "", board: "", roomPub: "", roomMixed: "", roomMixedThread: "", hrRoutine: "", hrHook: "", hrImage: "", avatar: "", fresh: "" };

async function makeBot(name: string, section?: string) {
  const created = await api("POST", "/api/bots", { name, ...(section ? { section } : {}) }, BOSS);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const patched = await api("PATCH", `/api/bots/${created.body.bot.id}`, { modelSelection: { instanceId: "grok", model: "fake-model" } }, BOSS);
  expect(patched.status).toBe(200);
  return created.body.bot as { id: string; threadId: string };
}

async function upload(): Promise<string> {
  const res = await fetch(`${BASE}/api/attachments`, { method: "POST", headers: { "content-type": "image/png", authorization: `Bearer ${tokens[BOSS]}` }, body: new Uint8Array(PNG) });
  expect(res.status).toBe(201);
  return ((await res.json()) as { path: string }).path;
}
const nameOf = (path: string) => path.split(/[\\/]/).pop()!;

const settledReply = (threadId: string, text: string) => waitFor(async () => {
  const { body } = await api("GET", `/api/threads/${threadId}/messages`, undefined, BOSS);
  const messages = (body.messages ?? []) as Array<{ role: string; text?: string }>;
  const asked = messages.findIndex((m) => m.role === "user" && m.text?.includes(text));
  return asked >= 0 && messages.slice(asked + 1).some((m) => m.role === "bot" && m.text) ? messages : null;
});

posixOnly("per-bot visibility on a shared workspace", () => {
  beforeAll(async () => {
    chmodSync(FAKE_CLI, 0o755);
    home = mkdtempSync(join(tmpdir(), "dusk-bot-visibility-"));
    const data = join(home, ".duskbot");
    mkdirSync(data, { recursive: true });
    writeFileSync(join(data, "config.json"), JSON.stringify({
      instances: {
        grok: { driver: "grokAgent", config: { cli: FAKE_CLI, fullAuto: false } },
        // records every prompt it gets, so a test can read what a bot was told
        groktold: { driver: "grokAgent", environment: { FAKE_ACP_DUMP: join(home, "told"), FAKE_ACP_DUMP_PROMPT: "1" }, config: { cli: FAKE_CLI, fullAuto: false } },
      },
    }));
    const registry = new SessionRegistry({ file: join(data, "sessions.json") });
    tokens[BOSS] = registry.issue({ label: BOSS, scopes: ["admin", "client"] }).token;
    tokens[BOB] = registry.issue({ label: BOB, scopes: ["client"] }).token;
    registry.close();
    await start();

    const pub = await makeBot("Helpdesk Otter", "Ops");
    const hr = await makeBot("Payroll Zebra", "People");
    const board = await makeBot("Board Heron", "People");
    Object.assign(ids, { pub: pub.id, pubThread: pub.threadId, hr: hr.id, hrThread: hr.threadId, board: board.id });
    const roomPub = await api("POST", "/api/groups", { memberIds: [pub.id], name: "Front desk" }, BOSS);
    const roomMixed = await api("POST", "/api/groups", { memberIds: [pub.id, hr.id], name: "Pay questions",
      setup: { bulletin: "" } }, BOSS);
    expect(roomPub.status).toBe(201);
    expect(roomMixed.status).toBe(201);
    ids.roomPub = roomPub.body.group.id;
    ids.roomMixed = roomMixed.body.group.id;
    ids.pubSeat = roomPub.body.group.memberIds[0];
    ids.hrSeat = roomMixed.body.group.memberIds.find((id: string) => id !== ids.pubSeat);
    const later = Date.now() + 86_400_000;
    const routine = await api("POST", "/api/routines", { name: "Payslips", botId: hr.id, prompt: "Prepare payslips.", enabled: false,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: later } }, BOSS);
    expect(routine.status, JSON.stringify(routine.body)).toBe(201);
    ids.hrRoutine = routine.body.routine.id;
    const hook = await api("POST", "/api/webhooks", { name: "Payroll feed", botId: hr.id, prompt: "Read the payroll event.", enabled: false }, BOSS);
    expect(hook.status, JSON.stringify(hook.body)).toBe(201);
    ids.hrHook = hook.body.webhook.id;

    // An image sent in Payroll's thread, Payroll's avatar, and an image nothing uses yet.
    const inThread = await upload();
    ids.hrImage = nameOf(inThread);
    const sent = await api("POST", `/api/bots/${hr.id}/messages`, { text: `Salary sheet <attached-image path="${inThread}" />`, threadId: hr.threadId }, BOSS);
    expect(sent.status, JSON.stringify(sent.body)).toBe(202);
    expect(await settledReply(hr.threadId, "Salary sheet"), log.slice(-2_000)).not.toBeNull();
    const avatar = await upload();
    ids.avatar = nameOf(avatar);
    expect((await api("PATCH", `/api/bots/${hr.id}`, { avatarUrl: `/api/attachments/${ids.avatar}` }, BOSS)).status).toBe(200);
    ids.fresh = nameOf(await upload());
    // The helpdesk and Payroll talk in their shared room before Payroll is restricted.
    expect((await api("POST", `/api/groups/${ids.roomMixed}/messages`, { text: "SECRET-ROOM-42 layoffs list" }, BOSS)).status).toBe(202);
    expect(await waitFor(async () => {
      const { body } = await api("GET", `/api/threads/${roomMixed.body.group.threadId}/messages`, undefined, BOSS);
      return (body.messages ?? []).some((m: any) => m.role === "bot" && m.from?.botId === ids.pubSeat && m.text);
    }), log.slice(-2_000)).toBe(true);
    ids.roomMixedThread = roomMixed.body.group.threadId;

    const restricted = await api("PATCH", `/api/bots/${hr.id}`, { visibility: "admins" }, BOSS);
    expect(restricted.status, JSON.stringify(restricted.body)).toBe(200);
    expect(restricted.body.bot.visibility).toBe("admins");
    expect((await api("PATCH", `/api/bots/${board.id}`, { visibility: "admins" }, BOSS)).status).toBe(200);
  }, 90_000);

  afterAll(async () => {
    await waitForExit(child, { signal: "SIGTERM" });
    await removeTempDir(home);
  });

  it("lists a non-admin only the bots and rooms everyone may see", async () => {
    const bob = (await api("GET", "/api/bots?messages=5", undefined, BOB)).body;
    const bobBots = bob.bots.map((bot: any) => bot.id);
    expect(bobBots).toContain(ids.pub);
    expect(bobBots).not.toContain(ids.hr);
    expect(bobBots).not.toContain(ids.board);
    expect(bob.groups.map((group: any) => group.id)).toEqual([ids.roomPub]);
    expect(bob.sections).toEqual(["Ops", "Team Bots"]);
    expect(Object.keys(bob.computerControl).sort()).toEqual([...bobBots].sort());
    const text = JSON.stringify(bob);
    for (const hidden of [ids.hr, ids.hrThread, ids.board, ids.roomMixed, "Payroll Zebra", "Board Heron"]) expect(text).not.toContain(hidden);

    const boss = (await api("GET", "/api/bots?messages=0", undefined, BOSS)).body;
    expect(boss.bots.map((bot: any) => bot.id).sort()).toEqual([...bobBots, ids.hr, ids.hrSeat, ids.board].sort());
    expect(boss.groups.map((group: any) => group.id).sort()).toEqual([ids.roomPub, ids.roomMixed].sort());
    expect(boss.sections.sort()).toEqual(["Ops", "People", "Team Bots"]);
    expect(boss.bots.find((bot: any) => bot.id === ids.board).visibility).toBe("admins");
    expect((await api("GET", "/api/bots?messages=0")).body.bots).toHaveLength(bobBots.length + 3);
  });

  it("answers a non-admin's every route to a hidden bot, thread or room as not found", async () => {
    const hrMessage = (await api("GET", `/api/threads/${ids.hrThread}/messages`, undefined, BOSS)).body.messages[0].id;
    const refused: Array<[string, string, unknown?]> = [
      ["GET", `/api/threads/${ids.hrThread}/messages`],
      ["GET", `/api/threads/${ids.hrThread}/messages?around=${hrMessage}`],
      ["GET", `/api/threads/${ids.hrThread}/messages/${hrMessage}/image`],
      ["GET", `/api/threads/${ids.hrThread}/messages/${hrMessage}/tool`],
      ["GET", `/api/threads/${ids.hrThread}/export`],
      ["GET", `/api/threads/${ids.hrThread}/export?format=json`],
      ["POST", `/api/threads/${ids.hrThread}/respond`, { requestId: "x", behavior: "deny" }],
      ["POST", `/api/threads/${ids.hrThread}/messages/${hrMessage}/reactions`, { emoji: "👍" }],
      ["POST", `/api/bots/${ids.hr}/messages`, { text: "hello", threadId: ids.hrThread }],
      ["POST", `/api/bots/${ids.hr}/tasks`, { title: "mine" }],
      ["POST", `/api/bots/${ids.hr}/read`, { threadId: ids.hrThread }],
      ["POST", `/api/bots/${ids.hr}/interrupt`, { threadId: ids.hrThread }],
      ["POST", `/api/bots/${ids.hr}/respond`, { requestId: "x", behavior: "deny", threadId: ids.hrThread }],
      ["PATCH", `/api/bots/${ids.hr}`, { pinned: true }],
      ["POST", `/api/groups/${ids.roomMixed}/read`],
      ["POST", `/api/groups/${ids.roomMixed}/messages`, { text: "hi" }],
      ["PATCH", `/api/groups/${ids.roomMixed}`, { name: "mine now" }],
      ["PATCH", `/api/routines/${ids.hrRoutine}`, { enabled: true }],
      ["POST", `/api/routines/${ids.hrRoutine}/run`],
      ["DELETE", `/api/routines/${ids.hrRoutine}`],
      ["GET", `/api/attachments/${ids.hrImage}`],
      ["GET", `/api/attachments/${ids.avatar}`],
      ["GET", `/api/search?q=Zebra&threadId=${ids.hrThread}`],
    ];
    for (const [method, path, body] of refused) {
      const res = await api(method, path, body, BOB);
      expect(res.status, `${method} ${path}: ${JSON.stringify(res.body)}`).toBe(404);
      expect(JSON.stringify(res.body)).not.toContain("forbidden");
    }
    expect(await status("POST", "/api/routines", BOB, { name: "Mine", botId: ids.hr, prompt: "x", schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 86_400_000 } })).toBe(404);
    expect(await status("POST", "/api/groups", BOB, { memberIds: [ids.pub, ids.hr], name: "Sneaky" })).toBe(400);
    expect((await api("GET", "/api/routines", undefined, BOSS)).body.routines.find((r: any) => r.id === ids.hrRoutine).enabled).toBe(false);
    expect((await api("GET", `/api/bots?messages=0`, undefined, BOSS)).body.groups.find((g: any) => g.id === ids.roomMixed).name).toBe("Pay questions");

    expect(await status("GET", `/api/threads/${ids.hrThread}/messages`, BOSS)).toBe(200);
    expect(await status("GET", `/api/threads/${ids.hrThread}/export`, BOSS)).toBe(200);
    const hrImage = await fetch(`${BASE}/api/attachments/${ids.hrImage}`, { headers: headers(BOSS, false) });
    expect(hrImage.status).toBe(200);
    // attachment bytes are content-addressed: private browser cache only, never a shared cdn
    expect(hrImage.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(hrImage.headers.get("cdn-cache-control")).toBe("no-store");
    expect(await status("GET", `/api/attachments/${ids.avatar}`, BOSS)).toBe(200);
    expect(await status("GET", `/api/attachments/${ids.fresh}`, BOB)).toBe(200);
    expect(await status("GET", `/api/threads/${ids.pubThread}/messages`, BOB)).toBe(200);
    expect(await status("POST", `/api/groups/${ids.roomPub}/read`, BOB)).toBe(200);
  });

  it("narrows search, routines, webhooks and the team map", async () => {
    const hits = async (as: string) => (await api("GET", "/api/search?q=Zebra", undefined, as)).body.hits as Array<{ threadId: string }>;
    expect((await hits(BOSS)).some((hit) => hit.threadId === ids.hrThread)).toBe(true);
    expect(await hits(BOB)).toEqual([]);
    expect((await api("GET", "/api/search?q=Otter", undefined, BOB)).body.hits.length).toBeGreaterThan(0);

    const routines = async (as: string) => (await api("GET", "/api/routines", undefined, as)).body.routines.map((r: any) => r.id);
    expect(await routines(BOSS)).toContain(ids.hrRoutine);
    expect(await routines(BOB)).not.toContain(ids.hrRoutine);
    const hooks = async (as: string) => (await api("GET", "/api/webhooks", undefined, as)).body.webhooks.map((w: any) => w.id);
    expect(await hooks(BOSS)).toContain(ids.hrHook);
    expect(await hooks(BOB)).not.toContain(ids.hrHook);

    const map = (await api("GET", "/api/team-map", undefined, BOB)).body;
    expect(JSON.stringify(map)).not.toContain(ids.hr);
  });

  it("marks as seen only the failed routine runs a non-admin may see", async () => {
    const failing = async (name: string, adminsOnly = false) => {
      const bot = await makeBot(name, "Ops");
      expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "missing-instance", model: "fake-model" } }, BOSS)).status).toBe(200);
      if (adminsOnly) expect((await api("PATCH", `/api/bots/${bot.id}`, { visibility: "admins" }, BOSS)).status).toBe(200);
      const routine = await api("POST", "/api/routines", { name: `${name} sweep`, botId: bot.id, prompt: `SECRET-${name}`, enabled: false,
        schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 86_400_000 } }, BOSS);
      expect(routine.status, JSON.stringify(routine.body)).toBe(201);
      const started = await api("POST", `/api/routines/${routine.body.routine.id}/run`, undefined, BOSS);
      expect(started.status, JSON.stringify(started.body)).toBeLessThan(300);
      return routine.body.routine.id as string;
    };
    const hidden = await failing("Ledger Lynx", true);
    const shown = await failing("Lobby Llama");
    const runOf = async (routineId: string) => (await api("GET", "/api/routines", undefined, BOSS)).body.runs.find((run: any) => run.routineId === routineId);
    expect(await waitFor(async () => (await runOf(hidden))?.status === "failed" && (await runOf(shown))?.status === "failed"), log.slice(-2_000)).toBe(true);

    const swept = await api("POST", "/api/routine-runs/seen-all", undefined, BOB);
    expect(swept.status).toBe(200);
    expect(swept.body.runs.map((run: any) => run.routineId)).toContain(shown);
    expect(JSON.stringify(swept.body)).not.toContain(hidden);
    expect(JSON.stringify(swept.body)).not.toContain("SECRET-Ledger Lynx");
    expect((await runOf(shown)).seenAt).toEqual(expect.any(Number));
    expect((await runOf(hidden)).seenAt).toBeUndefined();

    const adminSwept = await api("POST", "/api/routine-runs/seen-all", undefined, BOSS);
    expect(adminSwept.body.runs.map((run: any) => run.routineId)).toContain(hidden);
    expect((await runOf(hidden)).seenAt).toEqual(expect.any(Number));
  });

  it("withdraws real scan results when an audience changes before the response", async () => {
    const hold = join(home, ".duskbot", "hold-search-result");
    let pending: Promise<{ status: number; body: any }> | undefined;
    try {
      expect((await api("PATCH", `/api/bots/${ids.hr}`, { visibility: "everyone" }, BOSS)).status).toBe(200);
      expect((await api("GET", "/api/search?q=Zebra", undefined, BOB)).body.hits).toEqual(expect.arrayContaining([
        expect.objectContaining({ threadId: ids.hrThread }),
      ]));
      writeFileSync(hold, "fixture only");
      let finished = false;
      pending = api("GET", "/api/search?q=Zebra", undefined, BOB).finally(() => { finished = true; });
      expect(await waitFor(() => existsSync(`${hold}.ready`), 5000)).toBe(true);
      // The worker already found the private row; pause only delivery, so this cannot pass because revocation beat admission.
      expect(JSON.parse(readFileSync(`${hold}.ready`, "utf8"))).toEqual(expect.arrayContaining([
        expect.objectContaining({ threadId: ids.hrThread }),
      ]));
      expect((await api("PATCH", `/api/bots/${ids.hr}`, { visibility: "admins" }, BOSS)).status).toBe(200);
      expect(finished).toBe(false);
      rmSync(hold);
      const result = await pending;
      expect(result.status).toBe(200);
      expect(result.body.hits).toEqual([]);
    } finally {
      rmSync(hold, { force: true });
      rmSync(`${hold}.ready`, { force: true });
      await pending;
      await api("PATCH", `/api/bots/${ids.hr}`, { visibility: "admins" }, BOSS);
    }
  }, 20_000);

  it("keeps the audience an admin's setting", async () => {
    const member = await api("PATCH", `/api/bots/${ids.pub}`, { visibility: "admins" }, BOB);
    expect(member.status).toBe(403);
    expect(member.body.error).toContain("visibility");
    const invalid = await api("PATCH", `/api/bots/${ids.pub}`, { visibility: "nobody" }, BOSS);
    expect(invalid.status).toBe(400);
    expect((await api("GET", "/api/bots?messages=0", undefined, BOSS)).body.bots.find((b: any) => b.id === ids.pub).visibility).toBeUndefined();
  });

  it("streams a non-admin only what they may see, and hands a fresh snapshot to every non-admin stream when an audience changes", async () => {
    let bob = openStream(BOB);
    const admin = openStream(BOSS);
    try {
      expect(await bob.ready()).toBeTruthy();
      expect(await admin.ready()).toBeTruthy();
      expect((await api("POST", `/api/bots/${ids.hr}/messages`, { text: "Quarterly bonus plan", threadId: ids.hrThread }, BOSS)).status).toBe(202);
      expect(await settledReply(ids.hrThread, "Quarterly bonus plan")).not.toBeNull();
      expect(await waitFor(() => admin.frames.some((f) => f.kind === "message" && f.threadId === ids.hrThread && f.message?.text?.includes("Quarterly bonus plan")))).toBe(true);
      expect(await waitFor(() => admin.frames.some((f) => f.kind === "runtime" && f.event?.threadId === ids.hrThread))).toBe(true);
      expect((await api("POST", `/api/bots/${ids.pub}/messages`, { text: "Printer help", threadId: ids.pubThread }, BOSS)).status).toBe(202);
      expect(await waitFor(() => bob.frames.some((f) => f.kind === "message" && f.threadId === ids.pubThread))).toBe(true);
      for (const hidden of [ids.hr, ids.hrThread, ids.board, ids.roomMixed, "Quarterly bonus plan", "Payroll Zebra"]) expect(JSON.stringify(bob.frames)).not.toContain(hidden);

      expect((await api("PATCH", `/api/bots/${ids.hr}`, { visibility: "everyone" }, BOSS)).status).toBe(200);
      const arrived = await waitFor(() => bob.frames.find((f) => f.kind === "bot" && f.bot?.id === ids.hr));
      expect(arrived?.bot.name).toBe("Payroll Zebra");
      expect(arrived?.bot.visibility).toBeUndefined();
      expect(await waitFor(() => bob.state.ended)).toBe(true);
      await new Promise((r) => setTimeout(r, 300));
      expect(admin.state.ended).toBe(false);
      admin.close();
      bob = openStream(BOB, bob.state.cursor);
      expect((await bob.ready())?.resumed).toBe(false);
      expect((await api("GET", "/api/bots?messages=5", undefined, BOB)).body.groups.map((g: any) => g.id)).not.toContain(ids.roomMixed);

      const away = bob.state.cursor;
      bob.close();
      expect((await api("PATCH", `/api/bots/${ids.hr}`, { visibility: "admins" }, BOSS)).status).toBe(200);
      bob = openStream(BOB, away);
      expect((await bob.ready())?.resumed).toBe(false);
      const bobNow = (await api("GET", "/api/bots?messages=5", undefined, BOB)).body;
      expect(bobNow.bots.map((b: any) => b.id)).not.toContain(ids.hr);
      expect(bobNow.groups.map((g: any) => g.id)).not.toContain(ids.roomMixed);
      expect(await status("GET", `/api/threads/${ids.hrThread}/messages`, BOB)).toBe(404);
      expect((await api("PATCH", `/api/bots/${ids.pub}`, { color: "green" }, BOSS)).status).toBe(200);
      expect(await waitFor(() => bob.frames.some((f) => f.kind === "bot" && f.bot?.id === ids.pub))).toBe(true);
      const settled = openStream(BOB, bob.state.cursor);
      expect((await settled.ready())?.resumed).toBe(true);
      settled.close();
      const before = bob.frames.length;
      expect((await api("PATCH", `/api/bots/${ids.hr}`, { color: "purple" }, BOSS)).status).toBe(200);
      await new Promise((r) => setTimeout(r, 500));
      expect(bob.frames.slice(before).some((f) => JSON.stringify(f).includes(ids.hr))).toBe(false);
    } finally {
      bob.close();
      admin.close();
      await api("PATCH", `/api/bots/${ids.hr}`, { visibility: "admins" }, BOSS);
    }
  }, 90_000);

  it("streams a non-admin the Designs of the bots they see, and lets only an admin rename or delete one", async () => {
    const drawnBy = async (botId: string, threadId: string): Promise<string> => {
      const minted = await fetch(`${BASE}/api/testing/internal-capability`, {
        method: "POST", headers: { "content-type": "application/json", "x-dusk-test-capability": CAPABILITY_KEY }, body: JSON.stringify({ botId, threadId }),
      });
      const drawn = await fetch(`${BASE}/api/internal/designs`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${(await minted.json() as { token: string }).token}` },
        body: JSON.stringify({ action: "draw", name: "Poster", code: `Insert("canvas", { type: "frame", name: "Front" });` }),
      });
      const { text } = await drawn.json() as { text: string };
      expect(drawn.status, text).toBe(200);
      return /dsg_[0-9a-f]{8}/.exec(text)![0];
    };
    const [admin, bob] = [openStream(BOSS), openStream(BOB)];
    try {
      expect(await admin.ready()).toBeTruthy();
      expect(await bob.ready()).toBeTruthy();
      const hidden = await drawnBy(ids.hr, ids.hrThread);
      const shared = await drawnBy(ids.pub, ids.pubThread);
      for (const [bot, design] of [[ids.hr, hidden], [ids.pub, shared]]) {
        for (const [method, body] of [["PATCH", { name: "Bob's" }], ["DELETE"]] as const) expect(await status(method, `/api/bots/${bot}/designs/${design}`, BOB, body)).toBe(403);
        expect(await status("PATCH", `/api/bots/${bot}/designs/${design}`, BOSS, { name: "Leaflet" })).toBe(200);
        expect(await status("DELETE", `/api/bots/${bot}/designs/${design}`, BOSS)).toBe(200);
      }
      const seen = (stream: typeof bob, design: string) => stream.frames.filter((frame) => frame.design?.id === design || frame.designId === design).map((frame) => frame.kind === "design.deleted" ? "deleted" : frame.change && frame.design.name);
      const all = ["Poster", "Leaflet", "deleted"];
      expect(await waitFor(() => seen(bob, shared).includes("deleted"))).toBe(true);
      expect(seen(bob, shared).filter(Boolean)).toEqual(all);
      expect(seen(bob, hidden)).toEqual([]);
      for (const design of [shared, hidden]) expect(seen(admin, design).filter(Boolean)).toEqual(all);
    } finally {
      admin.close();
      bob.close();
    }
  }, 60_000);

  it("never shows a non-admin a bot created, copied or imported already restricted", async () => {
    const bob = openStream(BOB);
    try {
      expect(await bob.ready()).toBeTruthy();
      const created = await api("POST", "/api/bots", { name: "Layoffs Planning", visibility: "admins" }, BOSS);
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      expect(created.body.bot.visibility).toBe("admins");
      expect((await api("POST", "/api/bots", { name: "Bad", visibility: { people: ["nope"] } }, BOSS)).status).toBe(400);
      const manifest = await api("POST", "/api/teams/export", { name: "Copy" }, BOSS);
      expect(manifest.status, JSON.stringify(manifest.body)).toBe(200);
      const imported = await fetch(`${BASE}/api/teams/import?visibility=admins`, {
        method: "POST", headers: headers(BOSS), body: JSON.stringify(manifest.body),
      });
      const importedBody = await imported.json() as { bots: Array<{ id: string; name: string }> };
      expect(imported.status, JSON.stringify(importedBody)).toBe(201);
      const importedIds = importedBody.bots.map((bot) => bot.id);
      expect(importedIds.length).toBeGreaterThan(0);
      const boss = (await api("GET", "/api/bots?messages=0", undefined, BOSS)).body.bots;
      for (const id of importedIds) expect(boss.find((bot: any) => bot.id === id).visibility).toBe("admins");
      expect((await fetch(`${BASE}/api/teams/import?visibility=nobody`, { method: "POST", headers: headers(BOSS), body: JSON.stringify(manifest.body) })).status).toBe(400);
      await new Promise((r) => setTimeout(r, 500));
      const seen = JSON.stringify(bob.frames);
      for (const hidden of [created.body.bot.id, created.body.bot.threadId, "Layoffs Planning", ...importedIds]) expect(seen).not.toContain(hidden);
      const list = (await api("GET", "/api/bots?messages=0", undefined, BOB)).body.bots.map((bot: any) => bot.id);
      for (const id of [created.body.bot.id, ...importedIds]) expect(list).not.toContain(id);
      for (const id of [created.body.bot.id, ...importedIds]) await api("DELETE", `/api/bots/${id}`, undefined, BOSS);
    } finally {
      bob.close();
    }
  }, 90_000);

  it("sends a non-admin every bot without its audience or hidden teammates, whichever route answers", async () => {
    expect((await api("PATCH", `/api/bots/${ids.pub}`, { peers: [ids.board, ids.hr] }, BOSS)).status).toBe(200);
    const task = await api("POST", `/api/bots/${ids.pub}/tasks`, { title: "Bob's thread" }, BOB);
    expect(task.status).toBe(201);
    const answers = [
      ["read", await api("POST", `/api/bots/${ids.pub}/read`, { threadId: ids.pubThread }, BOB)],
      ["display", await api("PATCH", `/api/bots/${ids.pub}`, { pinned: true }, BOB)],
      ["profile", await api("PATCH", `/api/bots/${ids.pub}/profile`, { title: "Front desk" }, BOB)],
      ["task", task],
      ["switch", await api("POST", `/api/bots/${ids.pub}/tasks/${ids.pubThread}`, {}, BOB)],
      ["list", await api("GET", "/api/bots?messages=0", undefined, BOB)],
    ] as const;
    for (const [route, answer] of answers) {
      expect(answer.status, `${route}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
      const bots = [answer.body.bot, ...(answer.body.bots ?? [])].filter((bot: any) => bot?.id === ids.pub);
      expect(bots.length, route).toBeGreaterThan(0);
      for (const bot of bots) {
        expect(bot.visibility, route).toBeUndefined();
        if (bot.peers) expect(bot.peers, route).toEqual([]);
      }
      for (const hidden of [ids.board, ids.hr]) expect(JSON.stringify(answer.body), route).not.toContain(hidden);
    }
    expect((await api("PATCH", `/api/bots/${ids.pub}`, { pinned: false }, BOSS)).body.bot).toMatchObject({ peers: [ids.board, ids.hr] });
    expect((await api("PATCH", `/api/bots/${ids.pub}`, { peers: null, acknowledgePeerScope: true }, BOSS)).status).toBe(200);
  });

  it("keeps a room fewer people can see out of a visible bot's recall, and refuses to mix audiences in a room", async () => {
    // An engine that records its prompts shows exactly what the helpdesk was told.
    const asked = (await api("POST", `/api/bots/${ids.pub}/tasks`, { title: "Bob's question" }, BOB)).body.task.threadId as string;
    expect((await api("PATCH", `/api/bots/${ids.pub}/tasks/${asked}`, { modelSelection: { instanceId: "groktold", model: "fake-model" } }, BOSS)).status).toBe(200);
    const sent = await api("POST", `/api/bots/${ids.pub}/messages`, { text: "What have you been up to?", threadId: asked }, BOB);
    expect(sent.status, JSON.stringify(sent.body)).toBe(202);
    expect(await settledReply(asked, "What have you been up to?")).not.toBeNull();
    const told = readFileSync(join(home, "told.prompts.jsonl"), "utf8");
    expect(told).toContain("What have you been up to?");
    expect(told).not.toContain("Pay questions");
    expect(told).not.toContain("SECRET-ROOM-42");
    const minted = await fetch(`${BASE}/api/testing/internal-capability`, {
      method: "POST", headers: { "content-type": "application/json", "x-dusk-test-capability": CAPABILITY_KEY },
      body: JSON.stringify({ botId: ids.pub, threadId: ids.pubThread }),
    });
    const { token } = await minted.json() as { token: string };
    const search = await fetch(`${BASE}/api/internal/session-search?fromBotId=${ids.pub}&q=SECRET-ROOM-42`, { headers: { authorization: `Bearer ${token}` } });
    const found = await search.json() as { hits: Array<{ threadId: string }> };
    expect(search.status, JSON.stringify(found)).toBe(200);
    expect(found.hits.map((hit) => hit.threadId)).not.toContain(ids.roomMixedThread);

    expect((await api("POST", `/api/groups/${ids.roomMixed}/messages`, { text: "SECRET-AFTER-77 severance list" }, BOSS)).status).toBe(202);
    expect(await waitFor(async () => {
      const { body } = await api("GET", `/api/threads/${ids.roomMixedThread}/messages`, undefined, BOSS);
      const messages = body.messages ?? [];
      const asked = messages.findIndex((m: any) => m.text?.includes("SECRET-AFTER-77"));
      return asked >= 0 && messages.slice(asked + 1).some((m: any) => m.role === "bot" && m.from?.botId === ids.pubSeat && m.text);
    })).toBe(true);
    const roomToken = await fetch(`${BASE}/api/testing/internal-capability`, {
      method: "POST", headers: { "content-type": "application/json", "x-dusk-test-capability": CAPABILITY_KEY },
      body: JSON.stringify({ botId: ids.pubSeat, threadId: ids.roomMixedThread }),
    });
    const note = await fetch(`${BASE}/api/internal/memory`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${(await roomToken.json() as { token: string }).token}` },
      body: JSON.stringify({ action: "write", type: "workstream", fact: "Severance list: SECRET-AFTER-77 noted", meta: { name: "Severance list" } }),
    });
    expect(note.status).toBe(403);
    expect(((await note.json()) as { error: string }).error).toMatch(/visible to fewer people than you are/);
    expect((await api("PATCH", `/api/groups/${ids.roomMixed}`, { resetAudience: true }, BOSS)).status).toBe(200);
    const hrMinted = await fetch(`${BASE}/api/testing/internal-capability`, {
      method: "POST", headers: { "content-type": "application/json", "x-dusk-test-capability": CAPABILITY_KEY },
      body: JSON.stringify({ botId: ids.hrSeat, threadId: ids.roomMixedThread }),
    });
    const hrSearch = await fetch(`${BASE}/api/internal/session-search?fromBotId=${ids.hrSeat}&q=SECRET-ROOM-42`, {
      headers: { authorization: `Bearer ${(await hrMinted.json() as { token: string }).token}` },
    });
    expect(((await hrSearch.json()) as { hits: Array<{ threadId: string }> }).hits.map((hit) => hit.threadId)).toContain(ids.roomMixedThread);

    const mixed = await api("POST", "/api/groups", { memberIds: [ids.pub, ids.hr], name: "Another mix" }, BOSS);
    expect(mixed.status).toBe(400);
    expect(mixed.body.error).toMatch(/Bots in one room must be visible to the same people\. .+ and .+ are not/);
    const added = await api("PATCH", `/api/groups/${ids.roomPub}`, { memberIds: [ids.pub, ids.board] }, BOSS);
    expect(added.status).toBe(400);
    expect(added.body.error).toMatch(/Bots in one room must be visible to the same people/);
  }, 90_000);

  it("gives a bot a restricted Chief creates the Chief's own audience", async () => {
    expect((await api("PATCH", `/api/bots/${ids.board}`, { chiefOfStaff: true, approvalMode: "ask" }, BOSS)).status).toBe(200);
    const bob = openStream(BOB);
    try {
      expect(await bob.ready()).toBeTruthy();
      const boardThread = (await api("GET", "/api/bots?messages=0", undefined, BOSS)).body.bots.find((b: any) => b.id === ids.board).threadId;
      const minted = await fetch(`${BASE}/api/testing/internal-capability`, {
        method: "POST", headers: { "content-type": "application/json", "x-dusk-test-capability": CAPABILITY_KEY },
        body: JSON.stringify({ botId: ids.board, threadId: boardThread }),
      });
      const { token } = await minted.json() as { token: string };
      const engine = (await api("GET", "/api/instances", undefined, BOSS)).body.instances.find((instance: any) => instance.instanceId === "grok");
      const created = await fetch(`${BASE}/api/internal/create-bot`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: "Layoff Modeler", role: "Models RIF scenarios", instructions: "SECRET-INSTR model the reduction",
          modelSelection: { instanceId: "grok", model: engine.models.default } }),
      });
      // Applies at Ask too: dusk bot adds no card of its own.
      const made = await created.json() as { id: string; state: string };
      expect(created.status, JSON.stringify(made)).toBe(201);
      expect(made.state).toBe("applied");
      const admin = (await api("GET", "/api/bots?messages=0", undefined, BOSS)).body.bots.find((b: any) => b.id === made.id);
      expect(admin.visibility).toBe("admins");
      await new Promise((r) => setTimeout(r, 500));
      const list = (await api("GET", "/api/bots?messages=0", undefined, BOB)).body;
      expect(list.bots.map((b: any) => b.id)).not.toContain(made.id);
      for (const hidden of [made.id, "Layoff Modeler", "SECRET-INSTR"]) expect(JSON.stringify(bob.frames)).not.toContain(hidden);
      await api("DELETE", `/api/bots/${made.id}`, undefined, BOSS);
    } finally {
      bob.close();
      await api("PATCH", `/api/bots/${ids.board}`, { chiefOfStaff: false, approvalMode: "full" }, BOSS);
    }
  }, 60_000);

  it("keeps bots with different audiences from reaching each other", async () => {
    const roster = async (id: string) => {
      const { threadId } = (await api("GET", "/api/bots?messages=0", undefined, BOSS)).body.bots.find((bot: any) => bot.id === id);
      const minted = await fetch(`${BASE}/api/testing/internal-capability`, {
        method: "POST", headers: { "content-type": "application/json", "x-dusk-test-capability": CAPABILITY_KEY }, body: JSON.stringify({ botId: id, threadId }),
      });
      const listed = await fetch(`${BASE}/api/internal/agents?self=${id}`, { headers: { authorization: `Bearer ${(await minted.json() as { token: string }).token}` } });
      return JSON.stringify(await listed.json());
    };
    const hr = await roster(ids.hr);
    expect(hr).toContain("Board Heron");
    expect(hr).not.toContain("Helpdesk Otter");
    const pub = await roster(ids.pub);
    expect(pub).not.toContain("Payroll Zebra");
    expect(pub).not.toContain("Board Heron");
    expect((await api("PATCH", `/api/bots/${ids.board}`, { visibility: "everyone" }, BOSS)).status).toBe(200);
    expect(await roster(ids.hr)).not.toContain("Board Heron");
    expect(await roster(ids.pub)).toContain("Board Heron");
    expect((await api("PATCH", `/api/bots/${ids.board}`, { visibility: "admins" }, BOSS)).status).toBe(200);
  });

  it("never widens a room because a restricted bot left it; only an admin's reset does", async () => {
    expect((await api("PATCH", `/api/groups/${ids.roomMixed}`, { memberIds: [ids.pub] }, BOSS)).status).toBe(200);
    expect(await status("GET", `/api/threads/${ids.roomMixedThread}/messages`, BOB)).toBe(404);
    expect((await api("GET", "/api/bots?messages=0", undefined, BOB)).body.groups.map((g: any) => g.id)).not.toContain(ids.roomMixed);
    const floor = (await api("GET", "/api/bots?messages=0", undefined, BOSS)).body.groups.find((g: any) => g.id === ids.roomMixed).audienceFloor;
    expect(floor).toBe("admins");
    expect(await status("GET", `/api/threads/${ids.roomMixedThread}/messages`, BOSS)).toBe(200);
    const minted = await fetch(`${BASE}/api/testing/internal-capability`, {
      method: "POST", headers: { "content-type": "application/json", "x-dusk-test-capability": CAPABILITY_KEY },
      body: JSON.stringify({ botId: ids.pub, threadId: ids.pubThread }),
    });
    const search = await fetch(`${BASE}/api/internal/session-search?fromBotId=${ids.pub}&q=SECRET-ROOM-42`, {
      headers: { authorization: `Bearer ${(await minted.json() as { token: string }).token}` },
    });
    expect(((await search.json()) as { hits: Array<{ threadId: string }> }).hits.map((hit) => hit.threadId)).not.toContain(ids.roomMixedThread);
    expect((await api("PATCH", `/api/groups/${ids.roomMixed}`, { resetAudience: true }, BOB)).status).toBe(404);
    expect((await api("PATCH", `/api/groups/${ids.roomPub}`, { resetAudience: true }, BOB)).status).toBe(403);
    expect((await api("PATCH", `/api/groups/${ids.roomMixed}`, { resetAudience: true }, BOSS)).status).toBe(200);
    expect(await status("GET", `/api/threads/${ids.roomMixedThread}/messages`, BOB)).toBe(200);
    // Audit writes run after the response: the earlier reset may be the
    // newest row until this reset reaches disk. Wait for this receipt.
    const reset = await waitFor(async () => (await api("GET", "/api/admin-activity?what=visibility", undefined, BOSS)).body.entries.find((entry: any) =>
      entry.action === "room.audience-reset" && entry.target?.id === ids.roomMixed && entry.after?.audienceFloor === "everyone"), 3_000);
    expect(reset).toMatchObject({ who: BOSS, target: { id: ids.roomMixed }, before: { audienceFloor: "admins" }, after: { audienceFloor: "everyone" } });
  });
});
