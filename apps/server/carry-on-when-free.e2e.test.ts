import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";

import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { hostTimeout } from "./testing/host-timeout.ts";
import { launchScriptedBots, type ScriptedBot, type ScriptedBots } from "./testing/scripted-bots.ts";

const HALF = "Roofs: slate, tile,", NEVER_SENT = "The roof holds.";
const CUT = "was cut off at the output limit", UNSEEN = "was written outside send_message";
let bots: ScriptedBots;

function listChangedFilesSlowly(): void {
  const git = bots.gate("bin/git"), real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  rmSync(git);
  writeFileSync(git, `#!/bin/sh\ncase " $* " in *" diff --cached "*) /bin/sleep 1.5;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
}

function project(name: string): string {
  const folder = bots.gate(name);
  execFileSync("git", ["init", "-q", folder]);
  writeFileSync(`${folder}/roof.txt`, "slate\n");
  return folder;
}

const saidIn = async (bot: ScriptedBot) => (await bots.messages(bot.server, bot.threadId)).filter((row) => row.role === "bot" && row.kind === "text").map((row) => row.text);

beforeAll(async () => {
  bots = await launchScriptedBots(["desktop-w"], { env: { FAKE_CLAUDE_PLAIN_TEXT: NEVER_SENT, FAKE_CLAUDE_CUT_OFF_TEXT: HALF } });
  if (process.platform !== "win32") listChangedFilesSlowly();
  expect((await bots.api(bots.servers[0]!, "PATCH", "config", { threads: { maxConcurrentPerBot: 1 } })).status).toBe(200);
}, 120_000);
afterAll(async () => { await bots?.close(); }, 60_000);

it.concurrent("finishes an answer that was cut off, in a project whose changed files take long to list", async () => {
  const lead = await bots.bot(bots.servers[0]!, "Lead");
  bots.script(lead,
    { key: "cut-start", match: ["CUT-START"], steps: [{ tool: "start_thread", arguments: { title: "Roofs", message: "ROOFS please", project: project("roofs") } }], reply: "Started." },
    { key: "cut-half", match: ["ROOFS please"], reply: HALF },
    { key: "cut-rest", match: [CUT], reply: "thatch." },
    { key: "cut-told", match: [" finished"], repeat: true, reply: "Noted." });
  await bots.say(lead, "CUT-START");
  await expect.poll(async () => {
    const roofs = (await bots.tasks(lead)).find((task) => task.title === "Roofs");
    return roofs ? saidIn({ ...lead, threadId: roofs.threadId }) : [];
  }, { timeout: 30_000 }).toEqual([HALF, "thatch."]);
  expect(bots.unplanned(lead)).toEqual([]);
}, hostTimeout(90_000));

it.concurrent("sends an answer the person never got, in a project whose changed files take long to list", async () => {
  const bot = await bots.bot(bots.servers[0]!, "Roofer");
  const { task } = (await bots.api(bot.server, "POST", `bots/${bot.id}/tasks`, { title: "Roof", cwd: project("roof") })).body;
  const chat = { ...bot, threadId: task.threadId as string };
  expect(task.cwd).toBe(bots.gate("roof"));
  bots.script(chat,
    { key: "unseen-first", match: ["Does the roof hold?"], reply: NEVER_SENT },
    { key: "unseen-again", match: [UNSEEN], reply: "Yes, the roof holds." });
  await bots.say(chat, "Does the roof hold?");
  await expect.poll(() => saidIn(chat), { timeout: 30_000 }).toEqual(["Yes, the roof holds."]);
  expect(bots.unplanned(chat)).toEqual([]);
}, hostTimeout(90_000));

it.concurrent("sends an answer the person never got when another chat took the bot's only place first", async () => {
  const bot = await bots.bot(bots.servers[0]!, "Mason");
  const chat = async (title: string): Promise<ScriptedBot> => ({ ...bot, threadId: (await bots.api(bot.server, "POST", `bots/${bot.id}/tasks`, { title, cwd: project(title) })).body.task.threadId });
  const wall = await chat("wall"), gate = await chat("gate");
  bots.script(bot,
    { key: "wall-first", match: ["Does the wall hold?"], readyFile: bots.gate("wall-works"), gateFile: bots.gate("wall-ends"), reply: NEVER_SENT },
    { key: "gate-first", match: ["Is the gate shut?"], delayMs: 1_500, reply: "The gate is shut." },
    { key: "wall-again", match: [UNSEEN], reply: "Yes, the wall holds." });
  await bots.say(wall, "Does the wall hold?");
  await bots.reached("wall-works");
  await bots.say(gate, "Is the gate shut?");
  bots.open("wall-ends");
  await expect.poll(async () => [await saidIn(gate), await saidIn(wall)], { timeout: 30_000 }).toEqual([["The gate is shut."], ["Yes, the wall holds."]]);
  expect(bots.unplanned(bot)).toEqual([]);
}, hostTimeout(90_000));
