import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { OutgoingHttpHeaders } from "node:http";
import { connect, type TcpNetConnectOpts } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import { APP_STREAM, appStreamRequest } from "./device-bots/serve.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { launchLinkedServers, recentlyOfflineError, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { setMode } from "./testing/permission-mode.ts";
import type { RestartableServer } from "./testing/restartable-server.ts";
import { openSse, type SseRecorder } from "./testing/sse.ts";

const POLL = { timeout: 20_000, interval: 250 };
const FAKE_KNOBS = ["FAKE_CLAUDE_MODE", "FAKE_CLAUDE_ELICIT", "FAKE_CLAUDE_RELEASE"] as const;

let linked: LinkedServers;
let desktopD: LinkedServer;
let serverA: LinkedServer;
let gates: string;
let release: string;
let writer: { id: string; threadId: string };
let scout: { id: string; threadId: string };

type ListedBot = { id: string; threadId: string; name: string; section?: string; device?: { id: string; name: string }; deviceOffline?: boolean; unread?: boolean; defaultBot?: unknown; sidebarHidden?: boolean; tasks?: Array<{ threadId: string; activity?: string; unread?: boolean }> };
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function api(server: RestartableServer, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}
const listed = async (server: RestartableServer): Promise<{ bots: ListedBot[]; sections: string[] }> => api(server, "GET", "/api/bots?messages=0");
const bot = async (server: RestartableServer, id: string) => (await listed(server)).bots.find((one) => one.id === id);
const messages = async (server: RestartableServer, threadId: string): Promise<any[]> => (await api(server, "GET", `/api/threads/${threadId}/messages?limit=200`)).messages ?? [];
async function newBot(server: RestartableServer, name: string, section?: string): Promise<{ id: string; threadId: string }> {
  const { id } = (await runControlTako(["new-bot", "--name", name, ...(section ? ["--section", section] : []), "--url", server.url]) as { bot: { id: string } }).bot;
  return { id, threadId: (await bot(server, id))!.threadId };
}
async function askThenLeave(to: TcpNetConnectOpts, method: string, path: string, headers: OutgoingHttpHeaders): Promise<void> {
  const lines = Object.entries({ host: to.host, ...headers }).map(([name, value]) => `${name}: ${value}\r\n`).join("");
  const socket = connect(to, () => socket.end(`${method} ${path} HTTP/1.1\r\n${lines}\r\n`));
  await new Promise((resolve) => socket.on("error", () => {}).on("close", resolve).resume());
}

beforeAll(async () => {
  gates = mkdtempSync(join(tmpdir(), "tako-device-bots-"));
  release = join(gates, "release");
  const before = FAKE_KNOBS.map((key) => process.env[key]);
  Object.assign(process.env, {
    FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release,
    FAKE_CLAUDE_ELICIT: JSON.stringify({ mcp_server_name: "github", message: "Allow access?", mode: "form", requested_schema: { type: "object", properties: {} } }),
  });
  try {
    linked = await launchLinkedServers(["desktop-d", "server-a"]);
  } finally {
    FAKE_KNOBS.forEach((key, index) => { if (before[index] === undefined) delete process.env[key]; else process.env[key] = before[index]; });
  }
  [desktopD, serverA] = linked.servers as [LinkedServer, LinkedServer];
  expect((await api(desktopD, "PUT", "/api/home", { home: desktopD.id })).status).toBe(200);
  writer = await newBot(desktopD, "Writer", "Team");
  scout = await newBot(serverA, "Scout", "Team");
  const loner = await newBot(serverA, "Loner");
  await vi.waitFor(async () => {
    if (!await bot(desktopD, scout.id) || !await bot(serverA, writer.id)) throw new Error("the two Devices do not list each other's bots yet");
  }, POLL);
  const live = await openSse(`${desktopD.url}/api/events`);
  await vi.waitFor(async () => {
    await api(serverA, "PATCH", `/api/bots/${loner.id}`, { description: randomUUID() });
    if (!live.frames.some((frame) => frame.kind === "bot" && frame.bot.deviceId === serverA.id)) throw new Error("desktop-d does not hear server-a yet");
  }, POLL).finally(live.close);
}, 120_000);

afterAll(async () => {
  await linked?.close();
  await removeTempDir(gates);
}, 60_000);

describe("one bot list across Devices", () => {
  it("lists both Devices' bots in one list, each in its own section, with one Tako", async () => {
    await expect.poll(async () => (await listed(desktopD)).bots.filter((one) => !one.sidebarHidden).map((one) => one.name).sort(), POLL)
      .toEqual(["Loner", "Scout", "Writer", "tako"]);
    const fromDesktopD = await listed(desktopD);
    expect([...fromDesktopD.sections].sort()).toEqual(["Team"]);
    expect(fromDesktopD.bots.filter((one) => one.section === "Team").map((one) => one.name).sort()).toEqual(["Scout", "Writer"]);
    expect(fromDesktopD.bots.find((one) => one.name === "Loner")).toMatchObject({ deviceOffline: false });
    expect(fromDesktopD.bots.filter((one) => one.defaultBot)).toHaveLength(1);
    await expect.poll(async () => (await bot(serverA, writer.id))?.name, POLL).toBe("Writer");
    const boot = await api(desktopD, "GET", `/api/boot?messages=20&selected=${scout.id}`);
    expect(boot.chat.bots.map((one: ListedBot) => one.id)).toContain(scout.id);
  });

  it("names the Device each bot of the other one lives on, from either side, and none for its own", async () => {
    expect((await bot(desktopD, scout.id))?.device).toEqual({ id: serverA.id, name: "server-a" });
    expect((await bot(serverA, writer.id))?.device).toEqual({ id: desktopD.id, name: "desktop-d" });
    expect((await bot(desktopD, writer.id))?.device).toBeUndefined();
  });

  it("answers a change to the other Device's Chief of Staff without making it the chief here", async () => {
    expect((await api(serverA, "PATCH", `/api/bots/${scout.id}`, { chiefOfStaff: true })).bot).toMatchObject({ chiefOfStaff: true });
    try {
      const { status, bot: answered } = await api(desktopD, "PATCH", `/api/bots/${scout.id}`, { voiceSpeed: "1.25" });
      expect(status).toBe(200);
      expect(answered).toMatchObject({ id: scout.id, voiceSpeed: "1.25" });
      expect(answered).not.toHaveProperty("chiefOfStaff");
    } finally {
      await api(serverA, "PATCH", `/api/bots/${scout.id}`, { chiefOfStaff: false });
    }
  });

  it("opens a bot on the other Device, shows its card and its unread reply, and clears both from desktop-d", async () => {
    const live: SseRecorder = await openSse(`${desktopD.url}/api/events`);
    try {
      await setMode(serverA.url, "supervised");
      expect((await api(desktopD, "POST", `/api/bots/${scout.id}/messages`, { text: "Check the repos", threadId: scout.threadId })).status).toBeLessThan(300);
      await expect.poll(async () => (await messages(serverA, scout.threadId)).some((message) => message.role === "user" && message.text === "Check the repos"), POLL).toBe(true);

      const card = await live.until((frame) => frame.kind === "message" && frame.threadId === scout.threadId && frame.message?.card?.requestId);
      await expect.poll(async () => (await bot(desktopD, scout.id))?.tasks?.find((task) => task.threadId === scout.threadId)?.activity, POLL).toBe("waiting-on-you");
      const shown = (await messages(desktopD, scout.threadId)).find((message) => message.card?.requestId === card.message.card.requestId);
      expect(shown.card.answered).toBeFalsy();
      const inboxRow = async (server: RestartableServer) => ((await api(server, "GET", "/api/inbox")).rows as Array<{ id: string; unread: boolean; card?: { requestId: string } }>)
        .find((row) => row.card?.requestId === card.message.card.requestId);
      const line = await inboxRow(desktopD);
      expect(line).toMatchObject({ unread: true });
      expect((await api(desktopD, "POST", `/api/inbox/${line!.id}/read`)).status).toBe(200);
      expect(await inboxRow(serverA)).toMatchObject({ unread: false });

      expect((await api(desktopD, "POST", `/api/threads/${scout.threadId}/respond`, { requestId: card.message.card.requestId, behavior: "allow" })).status).toBe(200);
      await expect.poll(async () => (await messages(serverA, scout.threadId)).find((message) => message.card?.requestId === card.message.card.requestId)?.card.answered, POLL).toBeTruthy();
      writeFileSync(release, "");

      const reply = await live.until((frame) => frame.kind === "message" && frame.threadId === scout.threadId && frame.message?.role === "bot" && frame.message.kind === "text");
      expect((await messages(desktopD, scout.threadId)).map((message) => message.id)).toContain(reply.message.id);
      await expect.poll(async () => (await bot(desktopD, scout.id))?.unread, POLL).toBe(true);
      await expect.poll(async () => (await bot(desktopD, scout.id))?.tasks?.find((task) => task.threadId === scout.threadId)?.activity, POLL).not.toBe("waiting-on-you");

      expect((await api(desktopD, "POST", `/api/bots/${scout.id}/read`, { threadId: scout.threadId })).status).toBeLessThan(300);
      expect((await bot(serverA, scout.id))?.unread).toBe(false);
      await live.until((frame) => frame.kind === "bot" && frame.bot?.id === scout.id && frame.bot.unread === false);
      await expect.poll(async () => (await bot(desktopD, scout.id))?.unread, POLL).toBe(false);
    } finally {
      live.close();
      await setMode(serverA.url, "full");
    }
  }, 90_000);

  it("hands a picture and a file sent from desktop-d to the bot on the other Device", async () => {
    const upload = async (path: string, type: string, body: Buffer) =>
      (await (await fetch(`${desktopD.url}${path}${path.includes("?") ? "&" : "?"}uploadId=${randomUUID()}`, { method: "POST", headers: { "content-type": type }, body })).json() as { path: string }).path;
    const notes = Buffer.from("Repos to check: web, api\n");
    const picture = await upload("/api/attachments", "image/png", PIXEL);
    const file = await upload("/api/files?name=notes.txt", "text/plain", notes);
    const text = `What is this?\n<attached-image path="${picture}" name="dot.png" />\n<attached-file path="${file}" name="R&amp;D $$ notes.txt" />`;
    expect((await api(desktopD, "POST", `/api/bots/${scout.id}/messages`, { text, threadId: scout.threadId })).status).toBeLessThan(300);

    const sent = await vi.waitFor(async () => {
      const found = (await messages(serverA, scout.threadId)).find((message) => message.role === "user" && String(message.text).startsWith("What is this?"));
      if (!found) throw new Error("the message has not reached server-a");
      return String(found.text);
    }, POLL);
    expect(sent).toContain('name="R&amp;D $$ notes.txt"');
    for (const [kind, bytes] of [["image", PIXEL], ["file", notes]] as const) {
      const there = new RegExp(`<attached-${kind} path="([^"]+)"`).exec(sent)![1]!;
      expect(there.startsWith(serverA.dataDir), kind).toBe(true);
      expect(readFileSync(there).equals(bytes), kind).toBe(true);
    }

    const onServerA = /<attached-file [^>]+>/.exec(sent)![0];
    expect((await api(desktopD, "POST", `/api/bots/${writer.id}/messages`, { text: `Scout made this.\n${onServerA}`, threadId: writer.threadId })).status).toBeLessThan(300);
    const back = await vi.waitFor(async () => {
      const found = (await messages(desktopD, writer.threadId)).find((message) => message.role === "user" && String(message.text).startsWith("Scout made this."));
      if (!found) throw new Error("the message is not in the chat yet");
      return String(found.text);
    }, POLL);
    const [, here, name] = /<attached-file path="([^"]+)" name="([^"]*)"/.exec(back)!;
    expect(name).toBe("R&amp;D $$ notes.txt");
    expect(here!.startsWith(desktopD.dataDir)).toBe(true);
    expect(readFileSync(here!).equals(notes)).toBe(true);
  }, 60_000);

  it("takes a message with a file sent again after its answer got lost as the one that arrived", async () => {
    const { path } = await (await fetch(`${desktopD.url}/api/files?name=plan.txt`, { method: "POST", headers: { "content-type": "text/plain" }, body: "Two beds, one path\n" })).json() as { path: string };
    const message = { text: `Read the garden plan.\n<attached-file path="${path}" name="plan.txt" />`, threadId: scout.threadId, sendId: randomUUID() };
    const send = () => api(desktopD, "POST", `/api/bots/${scout.id}/messages`, message);
    expect((await send()).status).toBe(202);
    const arrived = async () => (await messages(serverA, scout.threadId)).filter((one) => one.role === "user" && String(one.text).startsWith("Read the garden plan."));
    await expect.poll(async () => (await arrived()).length, POLL).toBe(1);
    expect(await send()).toMatchObject({ status: 202 });
    expect(await arrived()).toHaveLength(1);
  }, 60_000);

  it("names a file no Device has any more as the person sees it, with its & as it is", async () => {
    const text = `Read this.\n<attached-file path="/elsewhere/attachments/${randomUUID()}.xlsx" name="Q&amp;A.xlsx" />`;
    expect(await api(desktopD, "POST", `/api/bots/${writer.id}/messages`, { text, threadId: writer.threadId }))
      .toMatchObject({ status: 409, error: "Q&A.xlsx isn't on any of your devices any more. Nothing was sent." });
  });

  it("adds a tool server meant for one bot on the Device that bot lives on, and one for every bot where it was asked", async () => {
    const add = async (name: string, more: object = {}) => (await api(desktopD, "POST", "/api/mcp/servers", { name, command: "node", enabled: false, ...more })).status;
    expect([await add("scout-notes", { bot: scout.id }), await add("shared-notes")]).toEqual([201, 201]);

    const added = async (server: RestartableServer) => (await api(server, "GET", "/api/mcp/servers")).servers
      .filter(({ name }: { name: string }) => name.endsWith("-notes")).map(({ name, bot }: { name: string; bot?: string }) => ({ name, bot }));
    expect(await added(desktopD)).toEqual([{ name: "shared-notes", bot: undefined }]);
    expect(await added(serverA)).toEqual([{ name: "scout-notes", bot: scout.id }]);
  }, 60_000);

  it("keeps desktop-d answering after the app leaves a bot on the other Device while desktop-d is still asking that Device for the bot's computer", async () => {
    const computer = `/api/bots/${scout.id}/computer`;
    await askThenLeave({ host: "127.0.0.1", port: desktopD.port }, "GET", computer, {});
    expect((await api(desktopD, "GET", computer)).status).toBe(200);
    expect((await api(desktopD, "GET", "/api/health")).status).toBe(200);
  });

  it("keeps server-a answering after desktop-d drops its link request for the bot's computer before server-a has the answer", async () => {
    const computer = `/api/bots/${scout.id}/computer`;
    await askThenLeave({ host: serverA.address, port: linked.linkPort, localAddress: desktopD.address }, "POST", `/link/${APP_STREAM}`,
      { ...appStreamRequest("GET", computer, {}), "x-tako-device": desktopD.id, "content-length": "0" });
    expect((await api(desktopD, "GET", computer)).status).toBe(200);
    expect((await api(serverA, "GET", "/api/health")).status).toBe(200);
  });

  it("opens a chat of the other Device in the first moments after a restart", async () => {
    await desktopD.stop();
    await desktopD.start();
    expect(await api(desktopD, "GET", `/api/threads/${scout.threadId}/messages`)).toMatchObject({ status: 200 });
  }, 60_000);

  it("keeps a stopped Device's bots listed as offline, across a restart of desktop-d, and brings them back", async () => {
    const live = await openSse(`${desktopD.url}/api/events`);
    await serverA.stop();
    try {
      await live.until((frame) => frame.kind === "bot" && frame.bot?.id === scout.id && frame.bot.deviceOffline === true, 20_000);
    } finally {
      live.close();
    }
    const device = { id: serverA.id, name: "server-a" };
    expect(await bot(desktopD, scout.id)).toMatchObject({ name: "Scout", section: "Team", device, deviceOffline: true });
    expect(await api(desktopD, "GET", `/api/threads/${scout.threadId}/messages`)).toMatchObject({ status: 503, error: expect.stringMatching(recentlyOfflineError("server-a", ".")) });

    await desktopD.stop();
    await desktopD.start();
    await expect.poll(() => bot(desktopD, scout.id), POLL).toMatchObject({ name: "Scout", device, deviceOffline: true });

    await serverA.start();
    await expect.poll(async () => (await bot(desktopD, scout.id))?.deviceOffline, POLL).toBe(false);
    expect((await messages(desktopD, scout.threadId)).some((message) => message.text === "Check the repos")).toBe(true);
  }, 120_000);
});
