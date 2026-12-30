// Automations in the bot's chat, end to end: the real server and Claude driver, the scripted fake engine
// answering each turn by what it was sent, and the fake CLI's ask channel, which asks as the CLI does.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, it, type TestContext } from "vite-plus/test";

import { launchVerificationServer, runControlTako, type VerificationServer } from "../../scripts/control-tako.ts";
import { writeFileAtomic } from "./atomic.ts";
import { AUTOMATION_IN_CHAT_PROMPT, AUTOMATION_REPLY_PROMPT } from "./system-prompt.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { openSse } from "./testing/sse.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";

type RunningCase = Pick<TestContext, "expect" | "onTestFinished">;

type ScriptEntry = {
  key: string; match: string[]; reply: string; repeat?: boolean; gateFile?: string; expectContextIncludes?: string[]; fail?: boolean;
  steps?: Array<{ tool: string; arguments: Record<string, unknown> }>;
};

/** A fixed-offset zone where it is early afternoon now: a routine's plain report waits out the night's quiet hours, so a
 * run at the CI runner's night would hold the very notification these tests read. */
function afternoonZone(at = new Date()): string {
  const offset = ((13 - at.getUTCHours() + 36) % 24) - 11;
  return offset === 0 ? "Etc/GMT" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
}

let fixture: VerificationServer;
const turnsFolder = mkdtempSync(join(tmpdir(), "tako-automation-turns-"));
const scripts: Record<string, { script: ScriptEntry[] }> = {};
beforeAll(async () => {
  fixture = await launchVerificationServer({ ...process.env, TZ: afternoonZone(), FAKE_CLAUDE_DUMP_DIR: turnsFolder }, undefined, undefined, undefined, { scripted: true });
}, 120_000);
afterAll(async () => {
  console.info(JSON.stringify({ logPath: fixture?.info.logPath }));
  await fixture?.close();
  rmSync(turnsFolder, { recursive: true, force: true });
}, 60_000);

async function botOfItsOwn(name: string, { expect, onTestFinished }: RunningCase) {
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown, status?: number) => {
    const response = await fetch(`${url}${path}`, {
      method, headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = await response.json() as any;
    if (status === undefined) expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBeLessThan(300);
    else expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBe(status);
    return value;
  };
  const cli = (...args: string[]) => runControlTako([...args, "--url", url]) as Promise<any>;
  const { bot } = await cli("new-bot", "--name", name);
  const main = bot.activeTaskId as string;
  const planPath = join(dataDir, "room-plan.json");
  const script = (entries: ScriptEntry[], others: Record<string, ScriptEntry[]> = {}) => {
    scripts[bot.id] = { script: entries };
    for (const [id, each] of Object.entries(others)) scripts[id] = { script: each };
    writeFileAtomic(planPath, JSON.stringify(scripts));
  };
  const events = await openSse(`${url}/api/events`, { origin: url });
  onTestFinished(() => events.close());
  const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=200`)).messages as any[];
  const lines = async (threadId = main) => (await messages(threadId)).filter((message) => message.automation);
  const runs = async () => (await api("GET", "/api/routines")).runs as any[];
  const run = async (id: string) => (await runs()).find((candidate) => candidate.id === id);
  const routine = async (name: string) => (await api("POST", "/api/routines", {
    name, prompt: `Do the ${name} check.`, botId: bot.id, enabled: false,
    schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
  }, 201)).routine.id as string;
  const runNow = async (routineId: string) => (await api("POST", `/api/routines/${routineId}/run`, undefined, 201)).run.id as string;
  const settled = (id: string, status = "completed") => expect.poll(async () => (await run(id))?.status, { timeout: 30_000 }).toBe(status);
  const reported = (id: string, state: string) => expect.poll(async () => (await run(id))?.report?.state, { timeout: 30_000 }).toBe(state);
  const savedBot = async () => (await api("GET", "/api/bots")).bots.find((candidate: any) => candidate.id === bot.id);
  const notified = () => events.frames.filter((frame) => frame.kind === "notify").map((frame) => frame.notification as { kind: string; threadId: string; body: string });
  const header = (name: string) => `Routine ${JSON.stringify(name)}, do this now:`;
  /** Whether the turn the script answered with `key` was told that only its last reply leaves the run. */
  const told = (key: string, sentence: string) => {
    const turns = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { botId: string; planKey?: string; system?: string; prompt?: unknown });
    const turn = turns.find((candidate) => candidate.botId === bot.id && candidate.planKey === key);
    expect(turn, `no turn answered with ${key}`).toBeTruthy();
    return `${turn!.system}\n${JSON.stringify(turn!.prompt)}`.includes(sentence.trim());
  };
  const toldOnlyReplyLeaves = (key: string) => told(key, AUTOMATION_REPLY_PROMPT);
  const toldItWorksInChat = (key: string) => told(key, AUTOMATION_IN_CHAT_PROMPT);
  return { url, dataDir, api, cli, bot, main, script, messages, lines, runs, run, routine, runNow, settled, reported, savedBot, notified, header, toldOnlyReplyLeaves, toldItWorksInChat };
}

async function askChannelOf(threadId: string, { expect, onTestFinished }: RunningCase) {
  const turnOfThread = () => readdirSync(turnsFolder).filter((name) => /^dump-\d+\.json$/.test(name)).map((name) => JSON.parse(readFileSync(join(turnsFolder, name), "utf8")))
    .find((turn) => agentsEnv(turn.mcpConfig?.mcpServers?.agents)?.TAKO_THREAD_ID === threadId);
  await expect.poll(turnOfThread, { timeout: 20_000 }).toBeTruthy();
  const socketPath = turnOfThread().askSocket;
  const socket = connect(socketPath);
  onTestFinished(() => { socket.destroy(); });
  socket.on("error", () => {});
  await new Promise<void>((resolve, reject) => { socket.once("connect", resolve); socket.once("error", reject); });
  const answers: any[] = [];
  let buffered = "";
  socket.on("data", (chunk) => {
    buffered += chunk.toString();
    for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
      answers.push(JSON.parse(buffered.slice(0, at)));
      buffered = buffered.slice(at + 1);
    }
  });
  return { answers, ask: (question: object) => socket.write(`${JSON.stringify({ t: "ask", ...question })}\n`) };
}

it.concurrent("does not take a person's failed turn in the main chat for the run's own while the run waits on a teammate", async ({ expect, onTestFinished }) => {
  const s = await botOfItsOwn("Pepper", { expect, onTestFinished });
  const { bot: sam } = await s.cli("new-bot", "--name", "Sam");
  const samGate = join(s.dataDir, "sam-counts");
  s.script([
    { key: "run", match: [s.header("Stock check")], steps: [{ tool: "coordinate_bots", arguments: { title: "Work", bot_ids: [sam.id], message: "Count the boxes in stock." } }], reply: "Asked Sam to count the stock." },
    { key: "person", match: ["Any news?"], reply: "never", fail: true },
    { key: "resume", match: ["42 boxes"], reply: "We have 42 boxes in stock." },
  ], { [sam.id]: [{ key: "count", match: ["Count the boxes in stock."], reply: "Counted 42 boxes.", gateFile: samGate }] });
  const id = await s.runNow(await s.routine("Stock check"));
  await s.settled(id, "waiting");
  expect((await s.run(id)).threadId).toBe(s.main);
  await s.cli("send", "--bot", s.bot.id, "--task", s.main, "--text", "Any news?");
  await s.cli("wait", "--bot", s.bot.id, "--task", s.main, "--timeout", "20");
  await expect.poll(async () => (await s.messages(s.main)).some((message) => message.kind === "activity" && message.tool?.ok === false), { timeout: 20_000 }).toBe(true);
  expect(await s.run(id)).toMatchObject({ status: "waiting" });
  expect((await s.run(id)).error).toBeUndefined();
  writeFileSync(samGate, "done");
  await s.settled(id);
  await expect.poll(async () => (await s.messages(s.main)).filter((message) => message.role === "bot" && message.kind === "text").map((message) => message.text).at(-1), { timeout: 20_000 }).toBe("We have 42 boxes in stock.");
  expect(await s.lines()).toEqual([]);
}, 120_000);

it.concurrent("answers each run in the main chat as the bot's own reply, with no conversation, line or card of its own", async ({ expect, onTestFinished }) => {
  const s = await botOfItsOwn("Clove", { expect, onTestFinished });
  s.script([{ key: "run", match: [s.header("Inbox watch")], reply: "Acme replied: they need the invoice by Friday." }]);
  const id = await s.runNow(await s.routine("Inbox watch"));
  await s.settled(id);
  expect(await s.run(id)).toMatchObject({ threadId: s.main, resultsThreadId: s.main });
  expect((await s.run(id)).report).toBeUndefined();
  const transcript = await s.messages(s.main);
  expect(transcript.findLast((message) => message.role === "bot" && message.kind === "text")).toMatchObject({ text: "Acme replied: they need the invoice by Friday." });
  expect(transcript.find((message) => message.routineStart)).toMatchObject({ role: "user", routineStart: { name: "Inbox watch" } });
  expect(transcript.some((message) => message.automation || message.kind === "routine.run")).toBe(false);
  expect(s.toldOnlyReplyLeaves("run")).toBe(false);
  expect(s.toldItWorksInChat("run")).toBe(true);
  const saved = await s.savedBot();
  expect(saved.tasks.map((task: any) => task.threadId)).toEqual([s.main]);
  expect(saved.tasks[0].routineRunId).toBeUndefined();
  expect(saved.tasks[0].unread).toBe(true);
  expect(saved.unread).toBe(true);
  expect(s.notified().filter((notification) => notification.kind === "done" && notification.threadId === s.main).map((notification) => notification.body))
    .toEqual(["Inbox watch: Acme replied: they need the invoice by Friday."]);
}, 120_000);

it.concurrent("leaves the main chat read when a run there sends nothing", async ({ expect, onTestFinished }) => {
  const s = await botOfItsOwn("Thyme", { expect, onTestFinished });
  s.script([{ key: "run", match: [s.header("Inbox watch")], reply: "" }]);
  expect((await s.savedBot()).unread).toBe(false);
  const id = await s.runNow(await s.routine("Inbox watch"));
  await s.settled(id);
  expect(await s.run(id)).toMatchObject({ threadId: s.main });
  const saved = await s.savedBot();
  expect(saved.tasks[0].unread).toBe(false);
  expect(saved.unread).toBe(false);
  expect(s.notified().filter((notification) => notification.threadId === s.main)).toEqual([]);
}, 120_000);

it.concurrent("waits for the person's own turn in the main chat, never interrupts it, and answers right after", async ({ expect, onTestFinished }) => {
  const s = await botOfItsOwn("Sage", { expect, onTestFinished });
  const gate = join(s.dataDir, "finish-person-turn");
  s.script([
    { key: "person", match: ["Draft the weekly update."], reply: "Here is the weekly update draft.", gateFile: gate },
    { key: "run", match: [s.header("Inbox watch")], reply: "Acme replied." },
  ]);
  const routineId = await s.routine("Inbox watch");
  await s.cli("send", "--bot", s.bot.id, "--task", s.main, "--text", "Draft the weekly update.");
  await expect.poll(async () => (await s.savedBot()).tasks.find((task: any) => task.threadId === s.main)?.busy, { timeout: 20_000 }).toBe(true);
  const id = await s.runNow(routineId);
  await expect.poll(async () => (await s.run(id))?.attention, { timeout: 20_000 }).toMatch(/^Waiting to start/);
  expect(await s.run(id)).toMatchObject({ status: "queued", threadId: s.main });
  expect((await s.savedBot()).tasks.find((task: any) => task.threadId === s.main)?.busy).toBe(true);
  writeFileSync(gate, "done");
  await s.settled(id);
  await s.cli("wait", "--bot", s.bot.id, "--task", s.main, "--timeout", "20");
  expect((await s.messages(s.main)).filter((message) => message.role === "bot" && message.kind === "text").map((message) => message.text).slice(-2)).toEqual(["Here is the weekly update draft.", "Acme replied."]);
  expect((await s.savedBot()).tasks).toHaveLength(1);
}, 120_000);

it.concurrent("asks a run's question in the main chat, and the answer given there carries the run on", async ({ expect, onTestFinished }) => {
  const s = await botOfItsOwn("Cumin", { expect, onTestFinished });
  const gate = join(s.dataDir, "finish-run");
  s.script([{ key: "run", match: [s.header("Inbox watch")], reply: "Used the Work account: two new orders.", gateFile: gate }]);
  const id = await s.runNow(await s.routine("Inbox watch"));
  await s.settled(id, "running");
  const { answers, ask } = await askChannelOf(s.main, { expect, onTestFinished });
  ask({ kind: "question", id: "which-account", tool: "ask_user", input: { question: "Which account should I check?" } });
  await s.settled(id, "waiting");
  await expect.poll(async () => (await s.messages(s.main)).find((message) => message.kind === "options")?.card?.requestId, { timeout: 20_000 }).toBeTruthy();
  const cards = (await s.messages(s.main)).filter((message) => message.kind === "options");
  expect(cards).toHaveLength(1);
  expect(cards[0].automation).toBeUndefined();
  await s.api("POST", `/api/threads/${s.main}/respond`, { requestId: cards[0].card.requestId, behavior: "answer", message: "Work" });
  await expect.poll(() => answers.find((answer) => answer.id === "which-account"), { timeout: 20_000 }).toMatchObject({ t: "answer", behavior: "answer", message: "Work" });
  writeFileSync(gate, "done");
  await s.settled(id);
  expect((await s.messages(s.main)).filter((message) => message.role === "bot" && message.kind === "text").map((message) => message.text).at(-1)).toBe("Used the Work account: two new orders.");
  expect((await s.messages(s.main)).some((message) => message.automation)).toBe(false);
}, 120_000);

it.concurrent("turns the question a scheduled run ends on into a card that keeps needing the person until they answer, and then goes on", async ({ expect, onTestFinished }) => {
  const s = await botOfItsOwn("Fennel", { expect, onTestFinished });
  s.script([
    { key: "run", match: [`Scheduled routine ${JSON.stringify("Refund check")}, do this now:`], reply: "Two refunds came in.\nNEEDS INPUT: Refund both?" },
    { key: "answer", match: ["Yes, both."], reply: "Both are refunded." },
  ]);
  const { routine } = await s.api("POST", "/api/routines", { name: "Refund check", prompt: "Check the refunds.", botId: s.bot.id, enabled: true, schedule: { type: "once", at: Date.now() + 1_500 } }, 201);
  await expect.poll(async () => (await s.runs()).find((run) => run.routineId === routine.id), { timeout: 30_000 }).toMatchObject({ status: "completed", triggerSource: "schedule" });
  const chat = async () => (await s.messages(s.main)).filter((message) => message.role === "bot" && ["text", "options"].includes(message.kind)).map((message) => [message.kind, message.text]);
  expect((await chat()).slice(-2)).toEqual([["text", "Two refunds came in."], ["options", "Refund both?"]]);
  const task = async () => (await s.savedBot()).tasks.find((each: any) => each.threadId === s.main);
  await expect.poll(task, { timeout: 20_000 }).toMatchObject({ unread: true, activity: "waiting-on-you" });
  expect(s.notified().filter((notification) => notification.threadId === s.main).map(({ kind, body }) => [kind, body])).toEqual([["question", "Refund check: Refund both?"]]);

  await s.api("POST", `/api/bots/${s.bot.id}/read`, { threadId: s.main });
  expect(await task()).toMatchObject({ unread: false, activity: "waiting-on-you" });

  const card = (await s.messages(s.main)).findLast((message) => message.kind === "options").card;
  expect(card).toMatchObject({ requestType: "question", subtitle: "Refund both?" });
  await s.api("POST", `/api/threads/${s.main}/respond`, { requestId: card.requestId, behavior: "answer", message: "Yes, both." });
  await expect.poll(async () => (await chat()).at(-1), { timeout: 30_000 }).toEqual(["text", "Both are refunded."]);
  await expect.poll(async () => (await task()).activity ?? "idle", { timeout: 20_000 }).toBe("idle");
}, 120_000);

it.concurrent("reports an outside event's run into the main chat too, from a conversation of its own that stays out of the way", async ({ expect, onTestFinished }) => {
  const s = await botOfItsOwn("Ginger", { expect, onTestFinished });
  s.script([{ key: "lead", match: ["Draft a follow-up"], reply: "Drafted a follow-up for Ada.", repeat: true }]);
  const { webhook, credential } = await s.api("POST", "/api/webhooks", { name: "Sales form leads", prompt: "Draft a follow-up for the lead.", botId: s.bot.id }, 201);
  const response = await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "lead-1" }, body: JSON.stringify({ lead: "Ada" }) });
  expect(response.status).toBe(202);
  const { runId } = await response.json() as any;
  await s.settled(runId);
  await s.reported(runId, "posted");
  const done = await s.run(runId);
  expect(done).toMatchObject({ webhookId: webhook.id, resultsThreadId: s.main, triggerSource: "webhook" });
  expect(await s.lines()).toEqual([expect.objectContaining({ text: "Drafted a follow-up for Ada.", automation: expect.objectContaining({ trigger: "webhook", name: "Sales form leads" }) })]);
  expect(s.toldOnlyReplyLeaves("lead")).toBe(true);
  const saved = await s.savedBot();
  expect(saved.threadId).toBe(s.main);
  expect(saved.tasks.find((task: any) => task.threadId === done.threadId)).toMatchObject({ routineRunId: runId });
  expect(existsSync(join(s.dataDir, "room-plan.json"))).toBe(true);
}, 120_000);

it.concurrent("lets an outside event's run open a thread, keeps that thread outside work, and reports its result into the main chat", async ({ expect, onTestFinished }) => {
  const s = await botOfItsOwn("Anise", { expect, onTestFinished });
  s.script([
    { key: "event", match: ["start a fix in its own thread"], steps: [{ tool: "start_thread", arguments: { title: "Crash fix", message: "FIX-CRASH: find out why the form crashes and fix it" } }], reply: "I opened a thread for the fix." },
    { key: "fix", match: ["FIX-CRASH"], reply: "Fixed: an empty name crashed the form." },
    { key: "result", match: ["#Crash fix finished"], reply: "The form no longer crashes on an empty name." },
  ]);
  const { credential } = await s.api("POST", "/api/webhooks", { name: "Bug reports", prompt: "When a bug report comes in, start a fix in its own thread.", botId: s.bot.id }, 201);
  const response = await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "bug-1" }, body: JSON.stringify({ report: "The form crashes." }) });
  expect(response.status).toBe(202);
  const { runId } = await response.json() as any;
  await s.settled(runId);
  await expect.poll(async () => (await s.lines()).map((line) => line.text), { timeout: 40_000 })
    .toEqual(["I opened a thread for the fix.", "The form no longer crashes on an empty name."]);
  const { threadId } = await s.run(runId);
  expect((await s.savedBot()).tasks.find((task: any) => task.title === "Crash fix")).toMatchObject({ outside: true, openedBy: { botId: s.bot.id, threadId } });
}, 120_000);

it.concurrent("counts an outside event's run that sends nothing as quiet: nothing in its own conversation or the chat, and no push", async ({ expect, onTestFinished }) => {
  const s = await botOfItsOwn("Sorrel", { expect, onTestFinished });
  s.script([{ key: "rss", match: ["Post the new titles"], reply: "", repeat: true }]);
  const { credential } = await s.api("POST", "/api/webhooks", { name: "RSS titles", prompt: "Post the new titles from titles or stories.", botId: s.bot.id }, 201);
  const pushes = async () => (await s.api("GET", "/api/notifications")).notifications.filter((notification: any) => notification.botId === s.bot.id).length;
  const before = await pushes();
  const response = await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "rss-1" }, body: JSON.stringify({ items: [{ title: "One" }, { title: "Two" }] }) });
  expect(response.status).toBe(202);
  const { runId } = await response.json() as any;
  await s.settled(runId);
  await s.reported(runId, "quiet");
  const done = await s.run(runId);
  const own = (await s.messages(done.threadId)).filter((message) => message.role === "bot" && message.kind === "text");
  expect(own).toEqual([]);
  expect(await s.lines()).toEqual([]);
  expect(await pushes()).toBe(before);
}, 120_000);

it.concurrent("still reports the person's own failed turn in a chat a run once continued", async ({ expect, onTestFinished }) => {
  const s = await botOfItsOwn("Basil", { expect, onTestFinished });
  s.script([
    { key: "continue", match: [s.header("Finish the report")], reply: "Picked up where I stopped: the report is done." },
    { key: "person", match: ["Plan the launch."], reply: "never", fail: true },
  ]);
  const { routine } = await s.api("POST", "/api/routines", {
    name: "Finish the report", prompt: "Do the Finish the report check.", botId: s.bot.id, schedule: { type: "limit_reset", engine: "claude" },
  }, 201);
  const id = await s.runNow(routine.id);
  await s.settled(id);
  expect(await s.run(id)).toMatchObject({ threadId: s.main });
  expect(await s.lines()).toEqual([]);
  expect(s.toldOnlyReplyLeaves("continue")).toBe(false);
  await s.cli("send", "--bot", s.bot.id, "--task", s.main, "--text", "Plan the launch.");
  await s.cli("wait", "--bot", s.bot.id, "--task", s.main, "--timeout", "20");
  // The failure is told to the person.
  const filed = () => s.notified().some((notification) => notification.kind === "incident" && notification.threadId === s.main);
  await expect.poll(filed, { timeout: 20_000 }).toBe(true);
}, 120_000);

it.concurrent("fails a run in the main chat as any failed turn there, with no line of its own", async ({ expect, onTestFinished }) => {
  const s = await botOfItsOwn("Dill", { expect, onTestFinished });
  s.script([{ key: "run", match: [s.header("Inbox watch")], reply: "never", fail: true, repeat: true }]);
  const id = await s.runNow(await s.routine("Inbox watch"));
  await s.settled(id, "failed");
  expect(await s.run(id)).toMatchObject({ threadId: s.main });
  expect(await s.lines()).toEqual([]);
  expect((await s.savedBot()).tasks).toHaveLength(1);
}, 120_000);

it.concurrent("tells the main chat about a run missed while the computer was off, which has no conversation of its own", async ({ expect }) => {
  const restartable = await launchRestartableServer({ scripted: true });
  const api = async (method: string, path: string, body?: unknown) => (await fetch(`${restartable.url}${path}`, {
    method, headers: { "content-type": "application/json", origin: restartable.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })).json() as Promise<any>;
  try {
    const { bot } = await runControlTako(["new-bot", "--name", "Pepper", "--url", restartable.url]) as any;
    const main = bot.activeTaskId as string;
    const { routine } = await api("POST", "/api/routines", {
      name: "Inbox watch", prompt: "Do the Inbox watch check.", botId: bot.id,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    await restartable.stop();
    const file = join(restartable.dataDir, "routines.json");
    const saved = JSON.parse(readFileSync(file, "utf8"));
    saved.routines.find((each: any) => each.id === routine.id).nextRunAt = Date.now() - 13 * 3_600_000;
    writeFileSync(file, JSON.stringify(saved));
    await restartable.start();
    await expect.poll(async () => (await api("GET", "/api/routines")).runs.map((run: any) => run.status), { timeout: 30_000 }).toEqual(["missed"]);
    const missed = (await api("GET", "/api/routines")).runs[0];
    expect(missed).toMatchObject({ resultsThreadId: main });
    expect(missed.threadId).toBeUndefined();
    await expect.poll(async () => (await api("GET", `/api/threads/${main}/messages?limit=200`)).messages
      .filter((message: any) => message.routineRun?.runId === missed.id).map((message: any) => message.routineRun.status), { timeout: 10_000 }).toEqual(["missed"]);
    const task = (await api("GET", "/api/bots")).bots.find((each: any) => each.id === bot.id).tasks.find((each: any) => each.threadId === main);
    expect(task.unread).toBe(true);
  } finally {
    await restartable.close();
  }
}, 120_000);
