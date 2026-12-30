import { existsSync, readFileSync, writeFileSync } from "node:fs";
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
  const { url, planPath } = server;
  const api = async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST") => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const parsed = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(parsed)}`).toBeLessThan(300);
    return parsed;
  };
  const bot = (await api("/api/bots", { name: "Postie" })).bot;
  const chief = (await api("/api/bots", { name: "Clive" })).bot;
  const task = async (threadId: string, botId = bot.id) => (await api("/api/bots?messages=0")).bots.find((one: any) => one.id === botId).tasks.find((row: any) => row.threadId === threadId);
  const owner = async (botId = bot.id) => (await api("/api/bots?messages=0")).bots.find((one: any) => one.id === botId);
  const notes = async () => (await api("/api/notifications")).notifications as any[];
  const notesOf = async (kind: string, botId = bot.id) => (await notes()).filter((note) => note.kind === kind && note.botId === botId);
  const messages = async (threadId: string) => (await api(`/api/threads/${threadId}/messages`)).messages as any[];
  const card = async (threadId: string, label = "Mailbox password") => (await messages(threadId)).findLast((message) => message.secret?.label === label);
  const say = (threadId: string, text: string, botId = bot.id) => api(`/api/bots/${botId}/messages`, { text, threadId, sendId: crypto.randomUUID() });
  const turns = () => existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  const said = async (threadId: string, text: string) => expect.poll(async () => (await messages(threadId)).some((message) => message.text === text && message.turnTerminal), { timeout: 20_000 }).toBe(true);
  const settled = (threadId: string) => expect.poll(async () => (await task(threadId))?.busy, { timeout: 20_000 }).toBe(false);
  return { server, api, bot, chief, task, owner, notes, notesOf, messages, card, say, turns, said, settled, plan: (plan: unknown) => writeFileSync(planPath, JSON.stringify(plan)) };
}

it("a card in the person's own conversation: they are told, it waits on them until they write past it, and no \"finished\" says otherwise meanwhile", () => scenario(async (f) => {
  f.plan({ [f.bot.id]: { script: [
    { key: "ask", match: ["READ-MAIL"], steps: [ASK], reply: "ASKED: waiting for the password." },
    { key: "where", match: ["WHERE"], reply: "STILL: the card is in this conversation." },
    { key: "resume", match: ["secret update"], reply: "RESUMED: no password, so no mail." },
  ] } });
  const thread = f.bot.threadId;
  await f.say(thread, "READ-MAIL please");
  await f.said(thread, "ASKED: waiting for the password.");
  await f.settled(thread);

  await expect.poll(() => f.task(thread), { timeout: 10_000 }).toMatchObject({ activity: "waiting-on-you", busy: false });
  expect(await f.owner()).toMatchObject({ activity: "waiting-on-you", busy: false });
  await expect.poll(() => f.notesOf("secret"), { timeout: 10_000 }).toHaveLength(1);
  expect((await f.notesOf("secret"))[0]).toMatchObject({ threadId: thread, title: "Postie needs your Mailbox password", body: "To read the mail." });
  expect(await f.notesOf("done")).toEqual([]);
  expect((await f.api("/api/needs-you")).items).toEqual([expect.objectContaining({ kind: "question", threadId: thread, botId: f.bot.id, text: expect.stringContaining("Mailbox password") })]);

  await f.say(thread, "WHERE is the card?");
  await f.said(thread, "STILL: the card is in this conversation.");
  await f.settled(thread);
  await expect.poll(() => f.task(thread), { timeout: 10_000 }).toMatchObject({ activity: "idle", busy: false });
  expect((await f.owner()).busy).toBe(false);
  expect((await f.api("/api/needs-you")).items).toEqual([]);
  await expect.poll(() => f.notesOf("done"), { timeout: 10_000 }).toHaveLength(1);
  expect(await f.notesOf("secret")).toHaveLength(1);

  const asked = await f.card(thread);
  await f.api(`/api/bots/${f.bot.id}/secret-cards/${asked.id}/dismiss`, { threadId: thread });
  await f.said(thread, "RESUMED: no password, so no mail.");
  await f.settled(thread);
  await expect.poll(() => f.task(thread), { timeout: 10_000 }).toMatchObject({ activity: "idle", busy: false });
  expect((await f.owner()).busy).toBe(false);
  expect((await f.api("/api/needs-you")).items).toEqual([]);
  await expect.poll(() => f.notesOf("done"), { timeout: 10_000 }).toHaveLength(2);
}), hostTimeout(90_000));

it("what rested on the person still does after a restart, with no second notification", () => scenario(async (f) => {
  f.plan({ [f.bot.id]: { script: [
    { key: "ask", match: ["READ-MAIL"], steps: [ASK], reply: "ASKED: waiting for the password." },
    { key: "any", match: [], repeat: true, reply: "OK" },
  ] } });
  const thread = f.bot.threadId;
  await f.say(thread, "READ-MAIL please");
  await f.said(thread, "ASKED: waiting for the password.");
  await f.settled(thread);
  await expect.poll(() => f.notesOf("secret"), { timeout: 10_000 }).toHaveLength(1);

  await f.server.stop();
  await f.server.start();
  await expect.poll(() => f.task(thread), { timeout: 20_000 }).toMatchObject({ activity: "waiting-on-you", busy: false });
  expect(await f.notesOf("secret")).toHaveLength(1);
  const asked = await f.card(thread);
  await f.api(`/api/bots/${f.bot.id}/secret-cards/${asked.id}/dismiss`, { threadId: thread });
  await expect.poll(async () => (await f.task(thread)).activity, { timeout: 20_000 }).not.toBe("waiting-on-you");
}), hostTimeout(90_000));

it("a card a webhook's run asks for reaches the person, and its report is not called finished", () => scenario(async (f) => {
  f.plan({ [f.bot.id]: { script: [
    { key: "hook", match: ["new-mail-signal"], repeat: true, steps: [ASK], reply: "ASKED: waiting for the password." },
    { key: "any", match: [], repeat: true, reply: "OK" },
  ] } });
  const hook = await f.api("/api/webhooks", { name: "New mail", prompt: "new-mail-signal: check the mailbox", botId: f.bot.id });
  const fired = await fetch(hook.credential.url, { method: "POST", headers: { authorization: `Bearer ${hook.credential.secret}`, "content-type": "application/json" }, body: "{}" });
  expect(fired.status).toBe(202);
  await expect.poll(() => f.notesOf("secret"), { timeout: 20_000 }).toHaveLength(1);
  const thread = (await f.notesOf("secret"))[0].threadId;
  expect((await f.card(thread))).toBeDefined();
  await f.settled(thread);
  await expect.poll(() => f.task(thread), { timeout: 10_000 }).toMatchObject({ activity: "waiting-on-you", busy: false });
  expect(await f.notesOf("done")).toEqual([]);
}), hostTimeout(90_000));
