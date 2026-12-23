// A turn parked on a card follows the card the bot replaced it with, and a card has one waiting turn. Real server and
// agents tools on the fake engine; nothing here reaches the user's data or port 8799.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vite-plus/test";
import { hostTimeout } from "./testing/host-timeout.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

const ASK = { tool: "request_credential", arguments: { label: "Mailbox password", reason: "To read the mail.", delivery: "ref" } };

async function scenario(test: (f: Awaited<ReturnType<typeof fixture>>) => Promise<void>): Promise<void> {
  const server = await launchRestartableServer({ scripted: true });
  try {
    await test(await fixture(server));
  } finally {
    await server.close();
  }
}

async function fixture(server: RestartableServer) {
  const { url, planPath, dataDir } = server;
  const api = async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST") => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const parsed = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(parsed)}`).toBeLessThan(300);
    return parsed;
  };
  const bot = (await api("/api/bots", { name: "Postie" })).bot;
  const chief = (await api("/api/bots", { name: "Clive" })).bot;
  const owner = async (botId = bot.id) => (await api("/api/bots?messages=0")).bots.find((one: any) => one.id === botId);
  const task = async (threadId: string) => (await owner()).tasks.find((row: any) => row.threadId === threadId);
  const messages = async (threadId: string) => (await api(`/api/threads/${threadId}/messages`)).messages as any[];
  const cards = async (threadId: string) => (await messages(threadId)).filter((message) => message.kind === "secret");
  const say = (threadId: string, text: string, botId = bot.id) => api(`/api/bots/${botId}/messages`, { text, threadId, sendId: crypto.randomUUID() });
  const said = (threadId: string, text: string) => expect.poll(async () => (await messages(threadId)).some((message) => message.text === text), { timeout: 20_000 }).toBe(true);
  const nodes = (): any[] => {
    const path = join(dataDir, "runtime.db");
    if (!existsSync(path)) return [];
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      return (db.prepare("SELECT json FROM assignments ORDER BY created_at, id").all() as Array<{ json: string }>).map((row) => JSON.parse(row.json));
    } finally { db.close(); }
  };
  const turns = () => existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  const handOff = async () => {
    await say(chief.threadId, "GET-MAIL please", chief.id);
    let work: string | undefined;
    await expect.poll(async () => {
      work = nodes().find((node) => node.assignee.botId === bot.id)?.assignee.destination.threadId;
      return Boolean(work) && (await cards(work!)).length === 1;
    }, { timeout: 20_000 }).toBe(true);
    await expect.poll(() => nodes().find((node) => node.assignee.botId === bot.id)?.status, { timeout: 20_000 }).toBe("needs_input");
    return work!;
  };
  return { server, api, bot, chief, owner, task, messages, cards, say, said, nodes, turns, handOff, dataDir, plan: (plan: unknown) => writeFileSync(planPath, JSON.stringify(plan)) };
}

const plans = (f: Awaited<ReturnType<typeof fixture>>) => ({
  [f.chief.id]: { script: [
    { key: "hand", match: ["GET-MAIL"], steps: [{ arguments: { title: "Mail", bot_ids: [f.bot.id], message: "WORK: read the mail" } }], reply: "HANDED: Postie is on it." },
    { key: "more", match: ["READ-THE-OTHER"], steps: [{ arguments: { title: "Other mail", bot_ids: [f.bot.id], message: "AGAIN: the other mailbox" } }], reply: "HANDED: that one too." },
    { key: "any", match: [], repeat: true, reply: "BACK: noted." },
  ] },
  [f.bot.id]: { script: [
    { key: "ask", match: ["WORK"], steps: [ASK], reply: "ASKED: waiting for the password." },
    { key: "again", match: ["AGAIN"], steps: [ASK], reply: "ASKED AGAIN: waiting for the password." },
    { key: "resume", match: ["secret update"], repeat: true, reply: "DONE: the mail is read." },
    { key: "any", match: [], repeat: true, reply: "OK" },
  ] },
});

it("a job parked on a card follows the newer card a second job put in its place, and saving that one carries both on", () => scenario(async (f) => {
  f.plan(plans(f));
  const work = await f.handOff();
  const first = (await f.cards(work))[0];
  const parked = () => f.nodes().find((node) => node.assignee.botId === f.bot.id && node.parentId);
  expect(parked()).toMatchObject({ status: "needs_input", cards: [first.id] });

  await f.said(f.chief.threadId, "BACK: noted.");
  await expect.poll(async () => (await f.owner(f.chief.id)).busy, { timeout: 20_000 }).toBe(false);
  await f.say(f.chief.threadId, "READ-THE-OTHER one please", f.chief.id);
  await f.said(work, "ASKED AGAIN: waiting for the password.");
  await expect.poll(() => f.cards(work).then((rows) => rows.length), { timeout: 20_000 }).toBe(2);
  const [older, newer] = await f.cards(work);
  expect(older.secret.superseded).toBe(true);
  await expect.poll(() => parked()?.cards, { timeout: 15_000 }).toEqual([newer.id]);
  await expect.poll(async () => (await f.task(work)).busy, { timeout: 15_000 }).toBe(false);

  const jobs = () => f.nodes().filter((node) => node.assignee.botId === f.bot.id && node.parentId);
  expect(jobs().map((job) => [job.status, job.cards])).toEqual([["needs_input", [newer.id]], ["needs_input", [newer.id]]]);

  await f.api(`/api/bots/${f.bot.id}/secret-cards/${newer.id}/save`, { threadId: work, value: "not-a-real-password" });
  await f.said(work, "DONE: the mail is read.");
  await expect.poll(() => jobs().map((job) => [job.status, job.result]), { timeout: 20_000 }).toEqual([["completed", "DONE: the mail is read."], ["completed", "DONE: the mail is read."]]);
}), hostTimeout(90_000));

it("at start, work left parked on a card nothing can answer is let go, and work on an open card stays", () => scenario(async (f) => {
  f.plan(plans(f));
  const work = await f.handOff();
  const card = (await f.cards(work))[0];
  const parked = () => f.nodes().find((node) => node.assignee.botId === f.bot.id && node.parentId);
  await f.server.stop();
  await f.server.start();
  await expect.poll(() => parked()?.status, { timeout: 20_000 }).toBe("needs_input");
  expect(parked()!.cards).toEqual([card.id]);

  // What an older build left behind: the card was replaced and the parked turn never heard.
  await f.server.stop();
  const db = new DatabaseSync(join(f.dataDir, "messages.db"));
  try {
    const row = db.prepare("SELECT json FROM messages WHERE id = ?").get(card.id) as { json: string };
    const message = JSON.parse(row.json);
    message.secret.superseded = true;
    db.prepare("UPDATE messages SET json = ? WHERE id = ?").run(JSON.stringify(message), card.id);
  } finally { db.close(); }
  await f.server.start();
  await expect.poll(() => parked()?.status, { timeout: 20_000 }).toBe("cancelled");
  expect(f.nodes().filter((node) => node.status === "needs_input")).toEqual([]);
}), hostTimeout(90_000));
