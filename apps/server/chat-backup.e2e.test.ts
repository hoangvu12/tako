import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { WireMessage } from "../../packages/shared/wire.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";
import { stageWorkspaceBackup } from "./workspace-backup.ts";

const PASSWORD = "correct horse battery";
const homeOutsideBefore = process.env.DUSK_VERIFY_HOME_OUTSIDE;
let server: RestartableServer;
let bot: { id: string; threadId: string };

async function api(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
const messages = async () => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=200`)).body.messages as WireMessage[];
const newestCard = async () => (await messages()).filter((message) => message.secret).at(-1)!;
const cardNow = async (id: string) => (await messages()).find((message) => message.id === id)!.secret!;
const answer = (card: WireMessage, verb: "save" | "dismiss", more = {}) => api("POST", `/api/bots/${bot.id}/secret-cards/${card.id}/${verb}`, { threadId: bot.threadId, ...more });
async function asked(): Promise<WireMessage> {
  expect((await api("POST", "/api/chat-backup", { botId: bot.id, threadId: bot.threadId })).status).toBe(201);
  return newestCard();
}

beforeAll(async () => {
  process.env.DUSK_VERIFY_HOME_OUTSIDE = "1";
  server = await launchRestartableServer({ scripted: true });
  bot = (await api("POST", "/api/bots", { name: "Sample" })).body.bot;
}, 60_000);
afterAll(async () => {
  await server?.close();
  rmSync(`${server.dataDir}-home`, { recursive: true, force: true });
  if (homeOutsideBefore === undefined) delete process.env.DUSK_VERIFY_HOME_OUTSIDE;
  else process.env.DUSK_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

it("makes the backup once the password is typed on the card, and puts a file in the chat that this password opens", async () => {
  const card = await asked();
  expect(await answer(card, "save", { value: "too short" })).toMatchObject({ status: 400, body: { error: "Use a password of at least 12 characters." } });
  expect((await answer(card, "save", { value: PASSWORD })).status).toBe(200);

  let ready: WireMessage | undefined;
  await expect.poll(async () => { ready = (await messages()).at(-1); return ready?.text; }, { timeout: 30_000 }).toMatch(/^Your backup is ready\./);
  expect((await cardNow(card.id)).backup).toBe("made");
  expect(JSON.stringify(await messages())).not.toContain(PASSWORD);

  const { id, name, bytes } = ready!.backup!;
  expect(name).toMatch(/^Tako-\d{4}-\d{2}-\d{2}\.takobackup$/);
  await server.stop();
  const hoursAgo = new Date(Date.now() - 5 * 60 * 60_000);
  utimesSync(join(server.dataDir, ".backups", id), hoursAgo, hoursAgo);
  await server.start();
  const file = Buffer.from(await (await fetch(`${server.url}/api/chat-backup/${id}`)).arrayBuffer());
  expect(file.byteLength).toBe(bytes);

  const elsewhere = mkdtempSync(join(tmpdir(), "dusk-chat-backup-"));
  try {
    writeFileSync(join(elsewhere, "sent.takobackup"), file);
    const { summary } = await stageWorkspaceBackup(elsewhere, join(elsewhere, "sent.takobackup"), { password: PASSWORD });
    expect(summary.bots).toBeGreaterThan(0);
  } finally { rmSync(elsewhere, { recursive: true, force: true }); }
}, 90_000);

it("takes the newest of two requests, and the person can cancel it while it waits", async () => {
  const first = await asked();
  await answer(first, "save", { value: PASSWORD });
  const second = await asked();
  await answer(second, "save", { value: PASSWORD });
  expect((await cardNow(first.id)).superseded).toBe(true);
  expect((await cardNow(second.id)).backup).toBe("waiting");

  expect((await answer(second, "dismiss")).status).toBe(200);
  expect((await cardNow(second.id)).backup).toBe("cancelled");
  expect((await api("GET", "/api/workspace-backup/status")).body.askedInChat.waitingUntil).toBeNull();
}, 60_000);

it("says so when Tako restarts before the backup was made, and never wrote the password down", async () => {
  const card = await asked();
  await answer(card, "save", { value: PASSWORD });
  await server.stop();
  expect(readFileSync(join(server.dataDir, ".backups", "chat-backup.json"), "utf8")).not.toContain(PASSWORD);
  await server.start();
  await expect.poll(async () => (await messages()).at(-1)!.text, { timeout: 10_000 }).toMatch(/^No backup was made: Tako restarted first/);
  expect((await cardNow(card.id)).backup).toBe("failed");
}, 60_000);
