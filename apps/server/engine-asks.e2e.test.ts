import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { setMode } from "./testing/permission-mode.ts";

type Card = { requestId?: string; subtitle?: string; answered?: string; dismissed?: boolean; expired?: boolean; answeredText?: string };
type Bot = { id: string; threadId: string };

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
const sockets: Socket[] = [];

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { url } = fixture.info;
  const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10_000) });
  expect(response.ok, `${method} ${path}: ${response.status}`).toBe(true);
  return await response.json() as T;
}

const cards = async (bot: Bot): Promise<Card[]> =>
  (await api<{ messages: Array<{ card?: Card }> }>("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages.flatMap(({ card }) => card ? [card] : []);

async function supervisedBot(name: string): Promise<Bot> {
  const { bot } = await api<{ bot: Bot }>("POST", "/api/bots", { name, soul: "Answer plainly.", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } });
  await setMode(fixture.info.url, "supervised");
  return bot;
}

const say = (bot: Bot, text: string) => api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text });

async function turnThatWaits(bot: Bot): Promise<string> {
  const dump = join(fixture.info.dataDir, "fake-claude-dump.json");
  rmSync(dump, { force: true });
  await say(bot, "Hold this turn.");
  await expect.poll(() => existsSync(dump), { timeout: 15_000 }).toBe(true);
  return (JSON.parse(readFileSync(dump, "utf8")) as { askSocket: string }).askSocket;
}

async function engineAsks(socketPath: string, tool: string, input: Record<string, unknown>): Promise<string> {
  const socket = connect(socketPath);
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => { socket.once("connect", resolve); socket.once("error", reject); });
  socket.on("error", () => {});
  const id = randomUUID();
  socket.write(JSON.stringify({ t: "ask", id, tool, input }) + "\n");
  return id;
}

beforeAll(async () => { fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "hang" }); }, 60_000);

afterAll(async () => {
  for (const socket of sockets) socket.destroy();
  await fixture?.close();
});

it("asks about a file step with the file's path and what is written, not with raw data", async () => {
  const bot = await supervisedBot("Writer");
  const engine = await turnThatWaits(bot);
  const asked = async (tool: string, input: Record<string, unknown>) => {
    const id = await engineAsks(engine, tool, input);
    await expect.poll(async () => (await cards(bot)).some((card) => card.requestId === id), { timeout: 10_000 }).toBe(true);
    return (await cards(bot)).find((card) => card.requestId === id)!.subtitle;
  };
  expect(await asked("Write", { file_path: "/tmp/report.md", content: "hello\nthere" })).toBe("/tmp/report.md\nhello\nthere");
  expect(await asked("Edit", { file_path: "/tmp/report.md", old_string: "hello", new_string: "goodbye" })).toBe("/tmp/report.md\ngoodbye");
}, 60_000);

it("takes what the person types while a question waits as its answer, and closes a question unanswered once its turn was stopped and the person wrote something else", async () => {
  const typed = await supervisedBot("Asker one");
  await engineAsks(await turnThatWaits(typed), "ask_user", { question: "Which boat should I book?", choices: ["The 7:30", "The 9:00"] });
  await expect.poll(async () => (await cards(typed)).length, { timeout: 10_000 }).toBe(1);
  await say(typed, "Never mind, what is the weather?");
  await expect.poll(async () => (await cards(typed))[0], { timeout: 10_000 }).toMatchObject({ answered: "answer", answeredText: "Never mind, what is the weather?" });

  const stopped = await supervisedBot("Asker two");
  await engineAsks(await turnThatWaits(stopped), "ask_user", { question: "Which boat should I book?", choices: ["The 7:30", "The 9:00"] });
  await expect.poll(async () => (await cards(stopped)).length, { timeout: 10_000 }).toBe(1);
  await api("POST", `/api/bots/${stopped.id}/interrupt`, { threadId: stopped.threadId });
  await expect.poll(async () => (await api<{ bots: Array<{ id: string; busy: boolean }> }>("GET", "/api/bots?messages=0")).bots.find(({ id }) => id === stopped.id)?.busy, { timeout: 10_000 }).toBe(false);
  expect((await cards(stopped))[0]!.answered).toBeUndefined();
  await say(stopped, "Never mind, what is the weather?");
  await expect.poll(async () => (await cards(stopped))[0], { timeout: 10_000 }).toMatchObject({ answered: "unavailable", dismissed: true });
  expect((await cards(stopped))[0]!.answeredText).toBeUndefined();
}, 90_000);
