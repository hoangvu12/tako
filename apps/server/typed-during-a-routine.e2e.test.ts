import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako, type VerificationServer } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIn } from "./testing/permission-mode.ts";

const REMIND = "Say exactly: the plumber comes at 14:00. Do nothing else.", MOVED = "the plumber comes at 15:00 instead";
const HOUR = 3_600_000, rfc = (at: number) => new Date(at).toISOString().replace(/\.\d{3}Z$/, "+00:00");
const folder = mkdtempSync(join(tmpdir(), "tako-typed-during-routine-")), answers = join(folder, "answers.json"), checks = join(folder, "checks.jsonl");
const answer = (decision: "allow" | "block", why: string) => JSON.stringify({ decision, why, rule: null });
let fixture: VerificationServer, planPath: string;
const plans: Record<string, unknown> = {};

beforeAll(async () => {
  writeFileSync(answers, JSON.stringify({ '"startedBy": "person"': answer("allow", "You asked for it."), neverAskRules: answer("block", "The saved task only sends the reminder.") }));
  fixture = await launchVerificationServer({ ...startIn("auto"), FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_TEXT_ROUTES: answers, FAKE_CLAUDE_TEXT_LOG: checks }, undefined, undefined, undefined, { scripted: true });
  planPath = join(fixture.info.dataDir, "room-plan.json");
}, 90_000);
afterAll(async () => { await fixture?.close(); await removeTempDir(folder); });

async function api(method: string, path: string, body?: unknown) {
  const { url } = fixture.info;
  const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json() as any;
  expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
  return result;
}
const cli = (...args: string[]) => runControlTako([...args, "--url", fixture.info.url]) as Promise<any>;
const plan = (botId: string, script: unknown[]) => { plans[botId] = { script }; writeFileSync(planPath, JSON.stringify(plans)); };
const turns = (): any[] => existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
const turnDone = (key: string) => expect.poll(() => turns().some((turn) => turn.planKey === key), { timeout: 30_000 }).toBe(true);
const questions = (): any[] => !existsSync(checks) ? [] : readFileSync(checks, "utf8").trim().split("\n").map((line) => JSON.parse(line).prompt as string)
  .filter((prompt) => prompt.includes('"neverAskRules"')).map((prompt) => JSON.parse(prompt.slice(prompt.indexOf("{"), prompt.lastIndexOf("}") + 1)));
const runOf = async (routineId: string) => (await api("GET", "/api/routines")).runs.find((run: any) => run.routineId === routineId);
const remindersOf = async (botId: string): Promise<any[]> => (await api("GET", "/api/routines")).routines.filter((one: any) => one.botId === botId);
const openCards = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages.filter((message: any) => message.card?.requestId && !message.card.answered);
const remindIn = async (botId: string, ms: number) => (await api("POST", "/api/routines", { name: "Plumber", prompt: REMIND, botId, enabled: true, schedule: { type: "once", at: Date.now() + ms } })).routine.id as string;

it("ends a reminder once it said its line, also while another bot still works on what the person asked for earlier in that chat", async () => {
  const gate = join(folder, "older-work"), bot = (await cli("new-bot", "--name", "Sweeper")).bot, helper = (await cli("new-bot", "--name", "Digger")).bot;
  plan(helper.id, [{ key: "dig", match: ["find old invoices"], steps: [], gateFile: gate, reply: "Found three." }]);
  plan(bot.id, [
    { key: "ask-helper", match: ["look for my invoices"], steps: [{ arguments: { bot_ids: [helper.id], title: "Invoices", message: "find old invoices" } }], reply: "Digger looks for them." },
    { key: "remind", match: [REMIND], steps: [], reply: "The plumber comes at 14:00." },
    { key: "back", match: ["assignment_status"], repeat: true, steps: [], reply: "Digger found three." },
  ]);
  await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "look for my invoices");
  await turnDone("ask-helper");
  const reminder = await remindIn(bot.id, 3_000);
  await turnDone("remind");
  try {
    await expect.poll(async () => (await runOf(reminder))?.status, { timeout: 15_000 }).toBe("completed");
  } finally {
    writeFileSync(gate, "");
  }
}, 120_000);

it("moves a reminder and turns it on again without a card when the person types a new time while its run still waits", async () => {
  const gate = join(folder, "own-work"), bot = (await cli("new-bot", "--name", "Minder")).bot, helper = (await cli("new-bot", "--name", "Caller")).bot;
  const reminder = await remindIn(bot.id, 3_000), at = Date.now() + HOUR;
  plan(helper.id, [{ key: "call", match: ["ask the plumber"], steps: [], gateFile: gate, reply: "Confirmed." }]);
  plan(bot.id, [
    { key: "remind-and-ask", match: [REMIND], steps: [{ arguments: { bot_ids: [helper.id], title: "Plumber", message: "ask the plumber" } }], reply: "The plumber comes at 14:00." },
    { key: "remind-again", match: [REMIND], steps: [], reply: "The plumber comes at 14:00." },
    { key: "move", match: [MOVED], steps: [{ tool: "trigger", arguments: { action: "update", trigger_id: reminder, schedule: { type: "once", at: rfc(at) } } }], reply: "Moved." },
    { key: "back", match: ["assignment_status"], repeat: true, steps: [], reply: "Confirmed." },
  ]);
  await expect.poll(async () => (await runOf(reminder))?.status, { timeout: 30_000 }).toBe("waiting");
  const before = questions().length;
  await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", MOVED);
  await turnDone("move");
  const said = turns().find((turn) => turn.planKey === "move").evidence.at(-1).response.result.content[0].text as string;
  expect(said).toContain("On again");
  expect(said).not.toContain("paused");
  expect(questions().slice(before)).toMatchObject([{ startedBy: "person", conversation: expect.arrayContaining([{ by: "person", text: MOVED }]) }]);
  expect((await runOf(reminder)).status).toBe("waiting");
  expect(await openCards(bot.activeTaskId)).toEqual([]);
  expect((await remindersOf(bot.id)).find((one) => one.id === reminder)).toMatchObject({ enabled: true, nextRunAt: Math.floor(at / 1000) * 1000 });
  const card = (await api("GET", `/api/threads/${bot.activeTaskId}/messages?limit=100`)).messages.findLast((message: any) => message.card?.routineRequest).card;
  await api("POST", `/api/threads/${bot.activeTaskId}/undo`, { requestId: card.requestId });
  expect((await remindersOf(bot.id)).find((one) => one.id === reminder)).toMatchObject({ enabled: false, nextRunAt: null });
  const soon = Date.now() + 2_000, runsOf = async () => (await api("GET", "/api/routines")).runs.filter((run: any) => run.routineId === reminder);
  await api("PATCH", `/api/routines/${reminder}`, { enabled: true, schedule: { type: "once", at: soon } });
  await expect.poll(async () => (await runsOf()).find((run: any) => run.scheduledFor === soon)?.status, { timeout: 30_000 }).toMatch(/running|waiting|completed/);
  expect((await runsOf()).find((run: any) => run.scheduledFor !== soon).status).toBe("waiting");
  await expect.poll(async () => (await runsOf()).find((run: any) => run.scheduledFor === soon)?.status, { timeout: 30_000 }).toBe("completed");
  writeFileSync(gate, "");
  await expect.poll(async () => (await runsOf()).map((run: any) => run.status), { timeout: 30_000 }).toEqual(["completed", "completed"]);
}, 120_000);

it("leaves the person's own turn running when they cancel a reminder that waits in that chat", async () => {
  const gate = join(folder, "handed-on"), answering = join(folder, "answering"), ready = join(folder, "answering-now"), bot = (await cli("new-bot", "--name", "Tender")).bot, helper = (await cli("new-bot", "--name", "Asker")).bot;
  const reminder = await remindIn(bot.id, 2_000);
  plan(helper.id, [{ key: "call", match: ["ask the plumber"], steps: [], gateFile: gate, reply: "Confirmed." }]);
  plan(bot.id, [
    { key: "remind-tender", match: [REMIND], steps: [{ arguments: { bot_ids: [helper.id], title: "Plumber", message: "ask the plumber" } }], reply: "The plumber comes at 14:00." },
    { key: "answer", match: ["what is the capital of Peru"], steps: [], readyFile: ready, gateFile: answering, reply: "Lima." },
  ]);
  try {
    await expect.poll(async () => (await runOf(reminder))?.status, { timeout: 30_000 }).toBe("waiting");
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "what is the capital of Peru");
    await expect.poll(() => existsSync(ready), { timeout: 30_000 }).toBe(true);
    await api("POST", `/api/routine-runs/${(await runOf(reminder)).id}/cancel`);
    writeFileSync(answering, "");
    await expect.poll(async () => (await api("GET", `/api/threads/${bot.activeTaskId}/messages?limit=100`)).messages.some((message: any) => message.text === "Lima."), { timeout: 30_000 }).toBe(true);
    expect((await runOf(reminder)).status).toBe("cancelled");
  } finally {
    for (const file of [gate, answering]) writeFileSync(file, "");
  }
}, 120_000);

it("keeps the work the person asked for when they cancel a reminder that waits in that chat", async () => {
  const mine = join(folder, "mine"), theirs = join(folder, "theirs"), bot = (await cli("new-bot", "--name", "Sorter")).bot;
  const [finder, asker] = [(await cli("new-bot", "--name", "Finder")).bot, (await cli("new-bot", "--name", "Phoner")).bot];
  plan(finder.id, [{ key: "dig", match: ["find old invoices"], steps: [], gateFile: mine, reply: "Found three." }]);
  plan(asker.id, [{ key: "call", match: ["ask the plumber"], steps: [], gateFile: theirs, reply: "Confirmed." }]);
  plan(bot.id, [
    { key: "ask-finder", match: ["look for my invoices"], steps: [{ arguments: { bot_ids: [finder.id], title: "Invoices", message: "find old invoices" } }], reply: "Finder looks for them." },
    { key: "remind-sorter", match: [REMIND], steps: [{ arguments: { bot_ids: [asker.id], title: "Plumber", message: "ask the plumber" } }], reply: "The plumber comes at 14:00." },
    { key: "back", match: ["assignment_status"], repeat: true, steps: [], reply: "Here are your three invoices." },
  ]);
  try {
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "look for my invoices");
    await turnDone("ask-finder");
    const reminder = await remindIn(bot.id, 2_000);
    await expect.poll(async () => (await runOf(reminder))?.status, { timeout: 30_000 }).toBe("waiting");
    await api("POST", `/api/routine-runs/${(await runOf(reminder)).id}/cancel`);
    writeFileSync(mine, "");
    await expect.poll(async () => (await api("GET", `/api/threads/${bot.activeTaskId}/messages?limit=100`)).messages.some((message: any) => message.text === "Here are your three invoices."), { timeout: 30_000 }).toBe(true);
    expect((await runOf(reminder)).status).toBe("cancelled");
  } finally {
    for (const file of [mine, theirs]) writeFileSync(file, "");
  }
}, 120_000);
