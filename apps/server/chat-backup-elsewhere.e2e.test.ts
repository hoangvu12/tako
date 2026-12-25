import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";

import type { WireMessage } from "../../packages/shared/wire.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const homeOutsideBefore = process.env.TAKO_VERIFY_HOME_OUTSIDE;
let linked: LinkedServers;
let here: LinkedServer;
let there: LinkedServer;
let dumps: string;
let bot: { id: string; threadId: string };

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
const messages = async () => (await api(here, "GET", `/api/threads/${bot.threadId}/messages?limit=200`)).body.messages as WireMessage[];

beforeAll(async () => {
  process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
  dumps = mkdtempSync(join(tmpdir(), "tako-backup-dumps-"));
  linked = await launchLinkedServers(["here", "there"], { scripted: true, env: { FAKE_CLAUDE_DUMP: join(dumps, "dump.json") } });
  [here, there] = linked.servers as [LinkedServer, LinkedServer];
  bot = (await api(there, "POST", "/api/bots", { name: "Sample" })).body.bot;
  await vi.waitFor(async () => expect((await api(here, "GET", "/api/bots?messages=0")).body.bots.map((one: { id: string }) => one.id)).toContain(bot.id), { timeout: 60_000, interval: 250 });
}, 120_000);
afterAll(async () => {
  await linked?.close();
  await removeTempDir(dumps);
  if (homeOutsideBefore === undefined) delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
  else process.env.TAKO_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

it("backs up the computer the bot is on, and hands its file to the person on another linked computer", async () => {
  expect((await api(here, "POST", "/api/chat-backup", { botId: bot.id, threadId: bot.threadId })).status).toBe(201);
  const card = (await messages()).find((message) => message.secret)!;
  expect((await api(here, "POST", `/api/bots/${bot.id}/secret-cards/${card.id}/save`, { threadId: bot.threadId, value: "correct horse battery" })).status).toBe(200);

  let ready: WireMessage | undefined;
  await expect.poll(async () => { ready = (await messages()).at(-1); return ready?.text; }, { timeout: 60_000 }).toMatch(/^Your backup is ready\./);
  const { id, bytes } = ready!.backup!;
  const download = await fetch(`${here.url}/api/chat-backup/${id}?threadId=${bot.threadId}`);
  expect(download.status).toBe(200);
  expect((await download.arrayBuffer()).byteLength).toBe(bytes);
  expect((await api(here, "GET", "/api/workspace-backup/status")).body.askedInChat.ready).toBeNull();
  expect((await api(there, "GET", "/api/workspace-backup/status")).body.askedInChat.ready.bytes).toBe(bytes);
}, 120_000);
