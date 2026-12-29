import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako, type VerificationServer } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

const REMIND = "Say exactly: the plumber comes at 14:00. Do nothing else.", SAID = "The plumber comes at 14:00.";
const POLL = { timeout: 30_000, interval: 100 };
const folder = mkdtempSync(join(tmpdir(), "tako-reminders-kept-"));
let fixture: VerificationServer, planPath: string;
const plans: Record<string, unknown> = {};

beforeAll(async () => {
  fixture = await launchVerificationServer({}, undefined, undefined, undefined, { scripted: true });
  planPath = join(fixture.info.dataDir, "room-plan.json");
}, 90_000);
afterAll(async () => { await fixture?.close(); await removeTempDir(folder); });

async function api(method: string, path: string, body?: unknown) {
  const { url } = fixture.info;
  const response = await fetch(`${url}/api/${path}`, { method, headers: { origin: url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json() as any;
  expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
  return result;
}
const newBot = async (name: string) => (await runControlTako(["new-bot", "--name", name, "--url", fixture.info.url]) as any).bot;
const plan = (botId: string, script: unknown[]) => { plans[botId] = { script }; writeFileSync(planPath, JSON.stringify(plans)); };
const send = (bot: any, text: string, threadId = bot.activeTaskId) => api("POST", `bots/${bot.id}/messages`, { threadId, text });
const turnDone = (key: string) => expect.poll(() => existsSync(`${planPath}.evidence.jsonl`) && readFileSync(`${planPath}.evidence.jsonl`, "utf8").includes(`"planKey":"${key}"`), POLL).toBe(true);
const started = (file: string) => expect.poll(() => existsSync(file), POLL).toBe(true);
const says = async (bot: any, text: string) => (await api("GET", `threads/${bot.activeTaskId}/messages?limit=100`)).messages.filter((message: any) => message.role === "bot" && message.text === text).length;
const remindIn = async (bot: any, ms: number) => (await api("POST", "routines", { name: "Plumber", prompt: REMIND, botId: bot.id, enabled: true, schedule: { type: "once", at: Date.now() + ms } })).routine.id as string;
const runOf = async (reminder: string) => (await api("GET", "routines")).runs.find((run: any) => run.routineId === reminder);
const statusOf = async (reminder: string) => (await runOf(reminder))?.status;

it("keeps a reminder that waits in a chat when the person stops their own message there", async () => {
  const asked = join(folder, "stop-asked"), answering = join(folder, "stop-answering"), never = join(folder, "stop-never");
  const [bot, helper] = [await newBot("Tender"), await newBot("Asker")];
  plan(helper.id, [{ key: "call", match: ["ask the plumber"], steps: [], gateFile: asked, reply: "Confirmed." }]);
  plan(bot.id, [
    { key: "remind-tender", match: [REMIND], steps: [{ arguments: { bot_ids: [helper.id], title: "Plumber", message: "ask the plumber" } }], reply: "I ask first." },
    { key: "answer", match: ["what is the capital of Peru"], steps: [], readyFile: answering, gateFile: never, reply: "Lima." },
    { key: "back", match: ["assignment_status"], repeat: true, steps: [], reply: SAID },
  ]);
  try {
    const reminder = await remindIn(bot, 1_000);
    await expect.poll(() => statusOf(reminder), POLL).toBe("waiting");
    await send(bot, "what is the capital of Peru");
    await started(answering);
    await api("POST", `bots/${bot.id}/interrupt`, { threadId: bot.activeTaskId });
    await expect.poll(async () => (await api("GET", "bots?messages=0")).bots.find((one: any) => one.id === bot.id).busy, POLL).toBeFalsy();
    writeFileSync(asked, "");
    await expect.poll(() => says(bot, SAID), POLL).toBe(1);
    await expect.poll(() => statusOf(reminder), POLL).toBe("completed");
    expect(await says(bot, "Lima.")).toBe(0);
  } finally {
    for (const file of [asked, never]) writeFileSync(file, "");
  }
}, 120_000);

it("says a reminder that came due behind the person's message once they stop that message", async () => {
  const answering = join(folder, "queue-answering"), never = join(folder, "queue-never"), bot = await newBot("Queuer");
  plan(bot.id, [
    { key: "answer-queuer", match: ["what is the capital of Peru"], steps: [], readyFile: answering, gateFile: never, reply: "Lima." },
    { key: "remind-queuer", match: [REMIND], steps: [], reply: SAID },
  ]);
  try {
    await send(bot, "what is the capital of Peru");
    await started(answering);
    const reminder = await remindIn(bot, 500);
    await expect.poll(() => statusOf(reminder), POLL).toBe("queued");
    await api("POST", `bots/${bot.id}/interrupt`, { threadId: bot.activeTaskId });
    await expect.poll(() => says(bot, SAID), POLL).toBe(1);
  } finally {
    writeFileSync(never, "");
  }
}, 120_000);

it("keeps the work the person asked for when they cancel a reminder in the middle of its turn", async () => {
  const mine = join(folder, "cancel-mine"), reminding = join(folder, "cancel-reminding"), never = join(folder, "cancel-never");
  const [bot, finder] = [await newBot("Sorter"), await newBot("Finder")];
  plan(finder.id, [{ key: "dig", match: ["find old invoices"], steps: [], gateFile: mine, reply: "Found three." }]);
  plan(bot.id, [
    { key: "ask-finder", match: ["look for my invoices"], steps: [{ arguments: { bot_ids: [finder.id], title: "Invoices", message: "find old invoices" } }], reply: "Finder looks for them." },
    { key: "remind-sorter", match: [REMIND], steps: [], readyFile: reminding, gateFile: never, reply: SAID },
    { key: "back-sorter", match: ["assignment_status"], repeat: true, steps: [], reply: "Here are your three invoices." },
  ]);
  try {
    await send(bot, "look for my invoices");
    await turnDone("ask-finder");
    const reminder = await remindIn(bot, 1_000);
    await started(reminding);
    await api("POST", `routine-runs/${(await runOf(reminder)).id}/cancel`);
    writeFileSync(mine, "");
    await expect.poll(() => says(bot, "Here are your three invoices."), POLL).toBe(1);
    expect([await statusOf(reminder), await says(bot, SAID)]).toEqual(["cancelled", 0]);
  } finally {
    for (const file of [mine, never]) writeFileSync(file, "");
  }
}, 120_000);

it.each(["move", "delete"])("says a reminder after its %s is undone while it still waited for the chat", async (change) => {
  const answering = join(folder, `${change}-answering`), answered = join(folder, `${change}-answered`), bot = await newBot(`Undo ${change}`);
  const { task } = await api("POST", `bots/${bot.id}/tasks`, { title: "Newest" }), chat = { ...bot, activeTaskId: task.threadId };
  const at = new Date(Date.now() + 3_600_000).toISOString().replace(/\.\d{3}Z$/, "+00:00");
  const script = [
    { key: `answer-${change}`, match: ["what is the capital of Peru"], steps: [], readyFile: answering, gateFile: answered, reply: "Lima." },
    { key: `remind-${change}`, match: [REMIND], steps: [], reply: SAID },
  ];
  plan(bot.id, script);
  try {
    await send(chat, "what is the capital of Peru");
    await started(answering);
    const reminder = await remindIn(bot, 500);
    await expect.poll(() => statusOf(reminder), POLL).toBe("queued");
    plan(bot.id, [...script, { key: change, match: [`${change} the plumber reminder`], steps: [change === "move" ? { tool: "trigger", arguments: { action: "update", trigger_id: reminder, schedule: { type: "once", at } } } : { tool: "delete_trigger", arguments: { trigger_id: reminder } }], reply: "Done." }]);
    await send(bot, `${change} the plumber reminder`);
    await expect.poll(() => statusOf(reminder), POLL).toBe("cancelled");
    const changed = async () => (await api("GET", `threads/${bot.activeTaskId}/messages?limit=100`)).messages.findLast((message: any) => message.card?.autoApplied)?.card.requestId;
    await expect.poll(changed, POLL).toBeTruthy();
    await api("POST", `threads/${bot.activeTaskId}/undo`, { requestId: await changed() });
    writeFileSync(answered, "");
    await expect.poll(() => says(chat, SAID), POLL).toBe(1);
  } finally {
    writeFileSync(answered, "");
  }
}, 120_000);

it("says a reminder and that it is late once there is room again when the disk is full at its time", async () => {
  const full = join(folder, "disk-full"), refused = join(folder, "disk-refused"), hook = join(folder, "disk-hook.mjs");
  writeFileSync(hook, `
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename } from "node:path";
const rename = fs.renameSync;
fs.renameSync = (from, to) => {
  if (basename(String(to)) === "routines.json" && fs.existsSync(${JSON.stringify(full)})) {
    fs.appendFileSync(${JSON.stringify(refused)}, "x");
    throw Object.assign(new Error("ENOSPC: no space left on device, rename"), { code: "ENOSPC" });
  }
  rename(from, to);
};
syncBuiltinESMExports();
`);
  const server = await launchRestartableServer({ scripted: true, env: { NODE_OPTIONS: `--import=${pathToFileURL(hook).href}` } });
  const call = async (method: string, path: string, body?: unknown): Promise<any> => (await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { bot } = await call("POST", "bots", { name: "Willow" });
    writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "remind-willow", match: [REMIND], repeat: true, steps: [], reply: SAID }] } }));
    await call("POST", "routines", { name: "Plumber", prompt: REMIND, botId: bot.id, enabled: true, schedule: { type: "once", at: Date.now() + 1_500 } });
    writeFileSync(full, "");
    await started(refused);
    await removeTempDir(full);
    const lines = async () => (await call("GET", `threads/${bot.threadId}/messages?limit=100`)).messages.map((message: any) => message.tool?.name ?? message.text)
      .filter((line: string) => line === SAID || line === "notice: “Plumber” is late because the disk was full.");
    await expect.poll(lines, POLL).toEqual(["notice: “Plumber” is late because the disk was full.", SAID]);
  } finally {
    await server.close();
  }
}, 120_000);
