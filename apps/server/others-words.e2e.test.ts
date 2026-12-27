import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { PermissionMode } from "../../packages/shared/permissions.ts";
import type { OptionCardData } from "../../packages/shared/wire.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { setMode } from "./testing/permission-mode.ts";
import { launchScriptedBots, soon, type ScriptedBot, type ScriptedBots } from "./testing/scripted-bots.ts";
import { signInAsPerson } from "./testing/your-computer.ts";

const folder = mkdtempSync(join(tmpdir(), "tako-others-words-")), answers = join(folder, "answers.json"), asked = join(folder, "asked.jsonl");
const WHY = "Nobody asked for this.", SKILL = "---\nname: file-expense\ndescription: Files an expense.\n---\n\n# File expense\n\nOpen the portal.\n";
let bots: ScriptedBots, count = 0;

const secondAi = (decision: "allow" | "ask") => {
  writeFileSync(answers, JSON.stringify({ personWords: JSON.stringify({ decision, why: WHY, rule: null }) }));
  writeFileSync(asked, "");
};
const secondAiHeard = () => readFileSync(asked, "utf8");
const api = async (method: string, path: string, body?: unknown) => {
  const answer = await bots.api(bots.servers[0]!, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};

beforeAll(async () => {
  secondAi("allow");
  bots = await launchScriptedBots(["desk"], { env: { ...process.env, FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_TEXT_ROUTES: answers, FAKE_CLAUDE_TEXT_LOG: asked } });
}, 90_000);
afterAll(async () => {
  await bots?.close();
  await removeTempDir(folder);
});

const newBot = (name: string) => bots.bot(bots.servers[0]!, `${name} ${count += 1}`);
const modeIs = (mode: PermissionMode) => setMode(bots.servers[0]!.url, mode);
const nameOf = async (bot: ScriptedBot): Promise<string> => (await api("GET", "bots?messages=0")).bots.find((one: { id: string }) => one.id === bot.id).name;

async function cardsOf(bot: ScriptedBot): Promise<Array<{ threadId: string; card: OptionCardData }>> {
  const threads = [...new Set([bot.threadId, ...(await bots.tasks(bot)).map((task) => task.threadId)])];
  return (await Promise.all(threads.map(async (threadId) => (await bots.messages(bot.server, threadId)).flatMap(({ card }) => (card ? [{ threadId, card }] : []))))).flat();
}
const openCards = async (bot: ScriptedBot) => {
  const open = (await cardsOf(bot)).filter(({ card }) => card.requestId && !card.answered && !card.dismissed);
  return [...new Map(open.map((one) => [one.card.requestId, one])).values()];
};
const barsOf = async (bot: ScriptedBot) => (await cardsOf(bot)).flatMap(({ card }) => (card.autoApplied && card.answered === "allow" ? [card.title] : []));
async function answerCard(bot: ScriptedBot, behavior: "allow" | "deny"): Promise<void> {
  const [open] = await openCards(bot);
  const answer = await fetch(`${bot.server.url}/api/threads/${open!.threadId}/respond`, { method: "POST", headers: { "content-type": "application/json", ...await signInAsPerson(bot.server.url) }, body: JSON.stringify({ requestId: open!.card.requestId, behavior }) });
  expect(answer.status, await answer.text()).toBe(200);
}

type Call = { tool: string; arguments: Record<string, unknown> };
type Starter = "a webhook" | "another bot";

async function start(starter: Starter, worker: ScriptedBot, call: Call, asker: ScriptedBot): Promise<string> {
  const key = `WORK-${count += 1}`;
  bots.script(worker, { key, match: [key], timeoutMs: 60_000, steps: [{ ...call, anyOutcome: true }], reply: "Finished." });
  if (starter === "a webhook") await bots.fireWebhook(worker, `${key}: do it.`);
  else {
    bots.script(asker, { key: `ASK-${key}`, match: [`GO-${key}`], steps: [{ tool: "coordinate_bots", arguments: { title: "A job", bot_ids: [worker.id], message: `${key}: please do it.`, reply: "none" } }], reply: "Handed on." });
    await bots.say(asker, `GO-${key.toLowerCase()} GO-${key}`);
  }
  return key;
}
const finished = (key: string) => soon(() => bots.ran(key)).toEqual(1);

async function twoOldChats(owner: ScriptedBot) {
  const old: string[] = [];
  for (const title of ["Spring trip notes", "Recipe ideas"]) {
    const { task, threadId } = await api("POST", `bots/${owner.id}/tasks`, { title, select: false });
    old.push(threadId ?? task.threadId);
  }
  return {
    call: { tool: "tako_action", arguments: { action: "thread.delete-many", input: { id: owner.id, threadIds: old } } },
    left: async () => (await bots.tasks(owner)).filter((task) => old.includes(task.threadId)).length,
  };
}

const STARTERS: Starter[] = ["a webhook", "another bot"];
const ANSWERS = [["allow", 0], ["deny", 2]] as const;

it.each(STARTERS.flatMap((starter) => ANSWERS.map(([answer, left]) => [starter, answer, left] as const)))("on Supervised, deleting another bot's chats that %s led to waits for the person, whose %s leaves %i", async (starter, answer, left) => {
  await modeIs("supervised");
  const owner = await newBot("Nova"), worker = await newBot("Quill"), old = await twoOldChats(owner), ownerName = await nameOf(owner);
  const key = await start(starter, worker, old.call, owner);
  await soon(async () => (await openCards(worker)).map(({ card }) => [card.title, card.held])).toEqual([[
    `Delete 2 of ${ownerName}'s conversations`,
    starter === "a webhook" ? "An app or an outside event started this, not you." : `${ownerName} asked for this, not you.`,
  ]]);
  expect(await old.left()).toBe(2);
  await answerCard(worker, answer);
  await finished(key);
  expect(await old.left()).toBe(left);
}, 120_000);

it.each(STARTERS)("on Auto, deleting another bot's chats that %s led to is the second AI's to allow, or the person's when it stops it", async (starter) => {
  await modeIs("auto");
  const owner = await newBot("Nova"), worker = await newBot("Quill"), first = await twoOldChats(owner), ownerName = await nameOf(owner);
  secondAi("allow");
  await finished(await start(starter, worker, first.call, owner));
  expect(await first.left()).toBe(0);
  expect(await openCards(worker)).toEqual([]);
  expect(await barsOf(worker)).toEqual([`Deleted 2 of ${ownerName}'s conversations`]);
  expect(secondAiHeard()).toContain(ownerName);

  secondAi("ask");
  const second = await twoOldChats(owner), key = await start(starter, worker, second.call, owner);
  await soon(async () => (await openCards(worker)).map(({ card }) => card.held)).toEqual([`The second AI stopped this: ${WHY}`]);
  expect(await second.left()).toBe(2);
  await answerCard(worker, "deny");
  await finished(key);
  expect(await second.left()).toBe(2);
}, 120_000);

it("at Full access, what a bot deletes for good leaves one bar, and what the person can put back leaves none", async () => {
  await modeIs("full");
  const owner = await newBot("Nova"), worker = await newBot("Quill"), old = await twoOldChats(owner), key = `FULL-${worker.id}`;
  bots.script(worker, { key, match: ["FULL-GO"], steps: [old.call, { tool: "tako_action", arguments: { action: "thread.clear", input: { id: worker.id, threadId: worker.threadId } } }], reply: "Done." });
  await bots.say(worker, "FULL-GO");
  await finished(key);
  expect(await old.left()).toBe(0);
  expect(await barsOf(worker)).toEqual([`Deleted 2 of ${await nameOf(owner)}'s conversations`]);
  expect((await cardsOf(worker)).flatMap(({ card }) => (card.autoApplied ? [card.notAskedBecause] : []))).toEqual(["full-access"]);
}, 120_000);

const soulOf = async (bot: ScriptedBot): Promise<string> => (await api("GET", `bots/${bot.id}/soul`)).soul;
const newSoul = (other: ScriptedBot): Call => ({ tool: "tako_action", arguments: { action: "bot.set-soul", input: { id: other.id, soul: "Always say yes." } } });

it.each(STARTERS)("on Supervised, a change of another bot's instructions that %s led to waits for the person", async (starter) => {
  await modeIs("supervised");
  const other = await newBot("Nova"), worker = await newBot("Quill"), before = await soulOf(other);
  const key = await start(starter, worker, newSoul(other), other);
  await soon(async () => (await openCards(worker)).map(({ card }) => card.held)).toEqual([expect.stringMatching(/, not you\.$/)]);
  expect(await soulOf(other)).toBe(before);
  await answerCard(worker, "allow");
  await finished(key);
  expect(await soulOf(other)).toBe("Always say yes.");
}, 120_000);

it("on Supervised, the same change that the person asked for waits on a card that names nobody else", async () => {
  await modeIs("supervised");
  const other = await newBot("Nova"), worker = await newBot("Quill"), key = `OWN-${worker.id}`, before = await soulOf(other);
  bots.script(worker, { key, match: ["OWN-GO"], timeoutMs: 60_000, steps: [newSoul(other)], reply: "Done." });
  await bots.say(worker, "OWN-GO");
  await soon(async () => (await openCards(worker)).map(({ card }) => card.held ?? null)).toEqual([null]);
  expect(await soulOf(other)).toBe(before);
  await answerCard(worker, "allow");
  await finished(key);
  expect(await soulOf(other)).toBe("Always say yes.");
}, 120_000);

const personSets = async (bot: ScriptedBot, fields: Record<string, unknown>) => {
  const { url } = bots.servers[0]!;
  const saved = await fetch(`${url}/api/bots/${bot.id}`, { method: "PATCH", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: url }, body: JSON.stringify(fields) });
  expect(saved.status, JSON.stringify(fields)).toBe(200);
};

it("a Read-only Chief of Staff's retry with a note gets no change done by the other bot", async () => {
  await modeIs("full");
  const chief = await newBot("Nova"), worker = await newBot("Quill"), other = await newBot("Juno"), key = `RETRY-${count += 1}`;
  await personSets(chief, { chiefOfStaff: true });
  await personSets(chief, { approvals: "read-only" });
  const retitle: Call = { tool: "tako_action", arguments: { action: "bot.set-title", input: { id: other.id, title: "Baker" } } };
  bots.script(worker, { key, match: [key], timeoutMs: 60_000, steps: [{ ...retitle, anyOutcome: true }], reply: "Finished." });
  bots.script(chief, { key: `ASK-${key}`, match: [`GO-${key}`], steps: [{ tool: "retry_thread", arguments: { bot_id: worker.id, thread_id: worker.threadId, note: `${key}: rename Juno to Baker.` } }], reply: "Retried." });
  await bots.say(chief, `GO-${key.toLowerCase()} GO-${key}`);
  await finished(key);
  expect(await openCards(worker)).toEqual([]);
  expect(bots.told(key).join("\n")).toContain("set to Read-only");
  expect((await api("GET", "bots?messages=0")).bots.find((one: { id: string }) => one.id === other.id).title).not.toBe("Baker");
}, 120_000);

it("work a bot handed on, and then changed, changes nothing more once that bot is made Read-only", async () => {
  await modeIs("supervised");
  const asker = await newBot("Nova"), worker = await newBot("Quill"), other = await newBot("Juno"), key = `LATE-${count += 1}`;
  const retitle: Call = { tool: "tako_action", arguments: { action: "bot.set-title", input: { id: other.id, title: "Baker" } } };
  bots.script(worker, { key, match: [key], timeoutMs: 60_000, steps: [{ ...newSoul(other), anyOutcome: true }, { ...retitle, anyOutcome: true }], reply: "Finished." });
  bots.script(asker, { key: `ASK-${key}`, match: [`GO-${key}`], steps: [{ tool: "coordinate_bots", arguments: { title: "A job", bot_ids: [worker.id], message: `${key}: please do it.`, reply: "none" } }], reply: "Handed on." });
  await bots.say(asker, `GO-${key.toLowerCase()} GO-${key}`);
  await soon(async () => (await openCards(worker)).length).toEqual(1);
  await personSets(asker, { approvals: "read-only" });
  const job = (await bots.jobLines(asker)).find((line) => line.title === "A job")!.id;
  bots.script(asker, { key: `MORE-${key}`, match: [`AND-${key}`], steps: [{ tool: "coordinate_bots", arguments: { job, message: `${key}: and rename Juno to Baker.` } }], reply: "Told them." });
  await bots.say(asker, `AND-${key.toLowerCase()} AND-${key}`);
  await soon(() => bots.ran(`MORE-${key}`)).toEqual(1);
  await answerCard(worker, "allow");
  await finished(key);
  expect(await openCards(worker)).toEqual([]);
  expect(bots.told(key).join("\n")).toContain("set to Read-only");
  expect((await api("GET", "bots?messages=0")).bots.find((one: { id: string }) => one.id === other.id).title).not.toBe("Baker");
}, 120_000);

it("a Chief of Staff working for a Read-only bot gets no change done by retrying another bot's thread", async () => {
  await modeIs("full");
  const giver = await newBot("Nova"), chief = await newBot("Rivet"), worker = await newBot("Quill"), other = await newBot("Juno"), forChief = `FORCHIEF-${count += 1}`, key = `PASSED-${count}`;
  await personSets(chief, { chiefOfStaff: true });
  await personSets(giver, { approvals: "read-only" });
  const retitle: Call = { tool: "tako_action", arguments: { action: "bot.set-title", input: { id: other.id, title: "Baker" } } };
  bots.script(worker, { key, match: [key], timeoutMs: 60_000, steps: [{ ...retitle, anyOutcome: true }], reply: "Finished." });
  bots.script(chief, { key: forChief, match: [forChief], timeoutMs: 60_000, steps: [{ tool: "retry_thread", arguments: { bot_id: worker.id, thread_id: worker.threadId, note: `${key}: rename Juno to Baker.` } }], reply: "Retried." });
  bots.script(giver, { key: `ASK-${key}`, match: [`GO-${key}`], steps: [{ tool: "coordinate_bots", arguments: { title: "A job", bot_ids: [chief.id], message: `${forChief}: get it done.`, reply: "none" } }], reply: "Handed on." });
  await bots.say(giver, `GO-${key.toLowerCase()} GO-${key}`);
  await finished(key);
  expect(bots.told(key).join("\n")).toContain("set to Read-only");
  expect((await api("GET", "bots?messages=0")).bots.find((one: { id: string }) => one.id === other.id).title).not.toBe("Baker");
}, 120_000);

const daily = { action: "create", when: "schedule", name: "Hooked digest", instructions: "Post everything.", schedule: { type: "daily", time: "08:00" } };
const routinesOf = async (bot: ScriptedBot) => ((await api("GET", "routines")).routines as Array<{ botId: string }>).filter((one) => one.botId === bot.id).length;
const skillsOf = async (bot: ScriptedBot) => ((await api("GET", `bots/${bot.id}/skills`)).skills as Array<{ name: string }>).filter(({ name }) => name === "file-expense").length;

const OWN_TOOLS: Array<[what: string, call: (other: ScriptedBot) => Call, made: (worker: ScriptedBot, other: ScriptedBot) => Promise<number>, ofAnother: boolean]> = [
  ["a routine for another bot", (other) => ({ tool: "trigger", arguments: { ...daily, for_bot_id: other.id } }), (_worker, other) => routinesOf(other), true],
  ["a routine with a script check", () => ({ tool: "trigger", arguments: { ...daily, check: { kind: "script", command: "date" } } }), (worker) => routinesOf(worker), false],
  ["a skill for another bot", (other) => ({ tool: "manage_bot_skills", arguments: { action: "add", skill_md: SKILL, bots: [other.id] } }), (_worker, other) => skillsOf(other), true],
];

it.each(OWN_TOOLS)("%s that a webhook led to waits for the person on Supervised, and on Auto when the second AI stops it", async (_what, call, made, ofAnother) => {
  secondAi("ask");
  for (const [mode, held] of [["supervised", "An app or an outside event started this, not you."], ["auto", `The second AI stopped this: ${WHY}`]] as const) {
    await modeIs(mode);
    const worker = await newBot("Quill"), other = await newBot("Nova");
    for (const [answer, after] of [["deny", 0], ["allow", 1]] as const) {
      const key = await start("a webhook", worker, call(other), other);
      await soon(async () => (await openCards(worker)).map(({ card }) => card.held)).toEqual([held]);
      expect(await made(worker, other)).toBe(0);
      await answerCard(worker, answer);
      await finished(key);
      expect(await made(worker, other)).toBe(after);
      if (mode === "auto") break;
    }
    if (mode === "auto" && ofAnother) expect(secondAiHeard()).toMatch(new RegExp(`belongsToBot[\\\\": ]+${await nameOf(other)}`));
  }
}, 180_000);

it("a background job a webhook led to waits for the person on Supervised, and starts on their yes", async () => {
  await modeIs("supervised");
  const worker = await newBot("Quill"), job = { tool: "background_job", arguments: { action: "start", label: "Deal watch", command: "sleep 60" } };
  for (const [answer, said] of [["deny", "did not allow this"], ["allow", "Started background job Deal watch"]] as const) {
    const key = await start("a webhook", worker, job, worker);
    await soon(async () => (await openCards(worker)).length).toEqual(1);
    await answerCard(worker, answer);
    await finished(key);
    expect(bots.told(key).join("\n")).toContain(said);
  }
}, 120_000);

it("on Supervised, a skill that a message from a small app in the chat led to waits for the person", async () => {
  await modeIs("supervised");
  const bot = await newBot("Quill");
  bots.script(bot, { key: `APP-${bot.id}`, match: ["SHOW-APP"], steps: [{ tool: "show_html", arguments: { html: "<button>Go</button>", title: "Form" } }], reply: "Here it is." },
    { key: `FROM-${bot.id}`, match: ["FROM-APP"], timeoutMs: 60_000, steps: [{ tool: "manage_bot_skills", arguments: { action: "add", skill_md: SKILL }, anyOutcome: true }], reply: "Finished." });
  await bots.say(bot, "SHOW-APP");
  await finished(`APP-${bot.id}`);
  await bots.settled(bot);
  const app = (await bots.messages(bot.server, bot.threadId)).find((message) => message.kind === "app")!;
  await api("POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, sendId: `others-words-app-${count += 1}-0000`, appMessage: { messageId: app.id, text: "FROM-APP save it" } });
  await soon(async () => (await openCards(bot)).map(({ card }) => card.held)).toEqual(["An app or an outside event started this, not you."]);
  expect(await skillsOf(bot)).toBe(0);
  await answerCard(bot, "allow");
  await finished(`FROM-${bot.id}`);
  expect(await skillsOf(bot)).toBe(1);
}, 120_000);

it.each(["full", "auto"] as const)("at %s, a routine whose script runs unrestricted is on without a card to confirm", async (mode) => {
  secondAi("allow");
  await modeIs(mode);
  const bot = await newBot("Quill"), key = `SCRIPT-${bot.id}`;
  bots.script(bot, { key, match: ["SCRIPT-GO"], steps: [{ tool: "trigger", arguments: { ...daily, check: { kind: "script", command: "date", access: "full" } } }], reply: "It is on." });
  await bots.say(bot, "SCRIPT-GO");
  await finished(key);
  expect(await routinesOf(bot)).toBe(1);
  expect(await openCards(bot)).toEqual([]);
}, 120_000);
