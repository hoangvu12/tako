import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { PermissionMode } from "../../packages/shared/permissions.ts";
import type { Routine, RoutineRun } from "../../packages/shared/routines.ts";
import type { OptionCardData } from "../../packages/shared/wire.ts";
import { asksAndRepeats, BLOCK_ID, blockedThenAsked } from "./testing/blocked-step.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startFakeApps, type FakeApps } from "./testing/fake-apps.ts";
import { setMode } from "./testing/permission-mode.ts";
import { launchScriptedBots, soon, type ScriptedBot, type ScriptedBots } from "./testing/scripted-bots.ts";
import { openSse } from "./testing/sse.ts";
import { alwaysAllowBotsOn, signInAsPerson } from "./testing/your-computer.ts";

const RULE = "Putting old supplier files in the bin", WHY = "Nobody asked for this.", SHARED_WHY = "The person's rule covers it.";
const folder = mkdtempSync(join(tmpdir(), "tako-schedule-script-")), answers = join(folder, "answers.json"), asked = join(folder, "asked.jsonl");
let bots: ScriptedBots, apps: FakeApps, mails: string[] = [], count = 0;

function secondAi(decision: "allow" | "block"): void {
  const underRule = JSON.stringify({ decision: "allow", why: SHARED_WHY, rule: null, matchedRule: RULE });
  writeFileSync(answers, JSON.stringify({ [RULE]: underRule, neverAskRules: JSON.stringify({ decision, why: WHY, rule: decision === "block" ? RULE : null }) }));
}
const checks = () => readFileSync(asked, "utf8").split("\n").filter((line) => line.includes("neverAskRules")).length;

beforeAll(async () => {
  writeFileSync(asked, "");
  secondAi("allow");
  apps = await startFakeApps();
  apps.answer = ({ action }) => action === "gmail_search_email" ? { mails } : { ok: true };
  bots = await launchScriptedBots(["desk", "laptop"], { env: { ...process.env, TAKO_APP_CATALOG_DIR: apps.catalogDir, FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_TEXT_ROUTES: answers, FAKE_CLAUDE_TEXT_LOG: asked } });
  await alwaysAllowBotsOn(bots.servers);
  for (const app of ["gmail", "googledrive", "shop"]) await api("POST", `connectors/apps/${app}/key`, { values: apps.key });
}, 120_000);
afterAll(async () => {
  await bots?.close();
  await apps?.close();
  await removeTempDir(folder);
}, 60_000);

const desk = () => bots.servers[0]!;
const forgetRules = () => api("PATCH", "config", { permissions: { rules: { askFirst: [], neverAsk: [] } } });
const modeIs = (mode: PermissionMode) => setMode(desk().url, mode);
const calls = (action: string) => apps.calls.filter((call) => call.action === action).length;

async function api(method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(`${desk().url}/api/${path}`, { method, headers: { "content-type": "application/json", ...await signInAsPerson(desk().url) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const said = await response.json();
  expect(response.status, `${method} ${path}: ${JSON.stringify(said)}`).toBeLessThan(300);
  return said;
}

interface Scheduled {
  bot: ScriptedBot;
  instructions: string;
  told: string;
  routine: Routine | undefined;
}

async function schedule(code: string, whenItWakes: object[] = [], { asksWhenSaved = false, more = {} }: { asksWhenSaved?: boolean; more?: object } = {}): Promise<Scheduled> {
  const number = count += 1, name = `Watch ${number}`, instructions = `Tell me what is new, job ${number}.`;
  const bot = await bots.bot(desk(), `Scout ${number}`);
  bots.script(bot,
    { key: `SAVE-${number}`, match: [`SAVE-${number}-NOW`], timeoutMs: 60_000, reply: "Saved.", steps: [{ anyOutcome: true, tool: "trigger", arguments: { action: "create", when: "schedule", name, instructions, schedule: { type: "interval", every_minutes: 1440 }, check: { kind: "script", says: `What is new for job ${number}`, code } } }] },
    { key: `WOKEN-${number}`, match: [instructions], repeat: true, timeoutMs: 60_000, reply: "Here is what is new.", steps: whenItWakes, ...more });
  await bots.say(bot, `SAVE-${number}-NOW`);
  if (asksWhenSaved) await answer(await openCard(bot));
  await soon(() => bots.ran(`SAVE-${number}`)).toEqual(1);
  await bots.settled(bot);
  const routine = ((await api("GET", "routines")).routines as Routine[]).find((one) => one.name === name);
  return { bot, instructions, routine, told: bots.told(`SAVE-${number}`).join("\n") };
}

const wakes = ({ bot, instructions }: Scheduled) => bots.turns(desk()).filter((turn) => turn.botId === bot.id && JSON.stringify(turn.prompt).includes(instructions) && !turn.planKey?.startsWith("SAVE-")).map(({ prompt }) => JSON.stringify(prompt));

async function runNow({ routine }: Scheduled): Promise<RoutineRun> {
  const { run } = await api("POST", `routines/${routine!.id}/run`);
  const now = async (): Promise<RoutineRun> => (await api("GET", "routines")).runs.find((one: RoutineRun) => one.id === run.id);
  await soon(async () => ["completed", "failed"].includes((await now()).status)).toEqual(true);
  return now();
}

async function openCard(bot: ScriptedBot): Promise<{ threadId: string; card: OptionCardData }> {
  const open = async () => (await Promise.all((await bots.tasks(bot)).map(async ({ threadId }) => (await bots.messages(desk(), threadId)).flatMap(({ card }) => (card?.requestId && !card.answered && !card.dismissed ? [{ threadId, card }] : []))))).flat();
  await soon(async () => (await open()).length > 0).toEqual(true);
  return (await open())[0]!;
}

const answer = ({ threadId, card }: { threadId: string; card: OptionCardData }, more: { saveRule?: true; behavior?: "deny" } = {}) =>
  api("POST", `threads/${threadId}/respond`, { requestId: card.requestId, behavior: "allow", ...more });

const quiet = { status: "completed", report: { state: "quiet" } };
const onLaptop = (command: string) => `await tako("run_command", { device: "laptop", command: ${JSON.stringify(command)} })`;
const BIN = { app: "googledrive", action: "drive_trash_file", input: { file_id: "supplier-2019" } };

it("reads the other computer and an app in one go, and wakes the bot only for something new", async () => {
  await modeIs("full");
  const file = join(folder, "downloads.txt");
  writeFileSync(file, "invoice-1.pdf\n");
  mails = ["Order 1041"];
  const watch = await schedule(`
    const files = ${onLaptop(`cat ${file}`)};
    const { mails } = await tako("run_app_action", { app: "gmail", action: "gmail_search_email", input: { subject: "Order" } });
    return [...files.split("\\n").filter((line) => line.endsWith(".pdf")), ...mails];`);
  expect(watch.routine, watch.told).toBeDefined();
  expect(watch.told).toContain("invoice-1.pdf");
  for (let times = 0; times < 2; times++) expect(await runNow(watch)).toMatchObject(quiet);
  expect(wakes(watch)).toEqual([]);

  writeFileSync(file, "invoice-1.pdf\ninvoice-2.pdf\n");
  mails = [...mails, "Order 1042"];
  expect(await runNow(watch)).toMatchObject({ status: "completed" });
  expect(wakes(watch)).toEqual([expect.stringMatching(/invoice-2\.pdf.*Order 1042/su)]);
  expect(await runNow(watch)).toMatchObject(quiet);
  expect(wakes(watch)).toHaveLength(1);
}, 180_000);

it("leaves the instructions and files a run copied out of what the app loads and hears live, and in the whole list", async () => {
  await modeIs("full");
  mails = [];
  const watch = await schedule(`return (await tako("run_app_action", { app: "gmail", action: "gmail_search_email", input: {} })).mails;`);
  const path = join(folder, "suppliers.txt");
  writeFileSync(path, "Acme");
  const attachments = [{ id: "suppliers", kind: "file", name: "suppliers.txt", path, size: 4 }];
  await api("PATCH", `routines/${watch.routine!.id}`, { attachments });
  mails = ["Order 2001"];
  const live = await openSse(`${desk().url}/api/events`, await signInAsPerson(desk().url));
  try {
    const { id } = await runNow(watch);
    await bots.settled(watch.bot);
    expect(wakes(watch)).toEqual([expect.stringMatching(/Order 2001.*suppliers\.txt/su)]);

    const read = async (address: string): Promise<RoutineRun> => (await api("GET", address)).runs.find((run: RoutineRun) => run.id === id);
    const { prompt, attachments: files, ...rest } = await read("routines");
    expect(prompt).toContain("Order 2001");
    expect(files).toEqual(attachments);
    expect(rest).toMatchObject({ status: "completed", output: "Here is what is new." });
    expect(await read("routines?since=0")).toEqual(rest);

    await live.until((frame) => frame.kind === "routine.run" && frame.run.id === id && frame.run.status === "completed");
    const heard = live.frames.filter((frame) => frame.kind === "routine.run" && frame.run.id === id);
    expect(heard.flatMap(({ run }) => Object.keys(run)).filter((field) => field === "prompt" || field === "attachments")).toEqual([]);
  } finally {
    live.close();
  }
}, 180_000);

it("saves nothing when the first try fails, and wakes the bot with the error when it fails later", async () => {
  await modeIs("full");
  const broken = await schedule("return missing.value;");
  expect(broken.routine).toBeUndefined();
  expect(broken.told).toContain("'missing' is not defined");
  const overSsh = await schedule(`return await tako("run_command", { command: "ssh -o ConnectTimeout=2 laptop.invalid ls" });`);
  expect(overSsh.routine).toBeUndefined();
  expect(overSsh.told).toContain("run_command's device");

  mails = [];
  const watch = await schedule(`const { mails } = await tako("run_app_action", { app: "gmail", action: "gmail_search_email", input: {} });
    if (mails.includes("Odd one")) throw new Error("That mail has no order number");
    return mails;`);
  mails = ["Odd one"];
  await runNow(watch);
  expect(wakes(watch)).toEqual([expect.stringContaining("That mail has no order number")]);
}, 180_000);

it("needs to say what a new script looks for, and keeps that when the bot mends the script", async () => {
  await modeIs("full");
  const bot = await bots.bot(desk(), "Ledger"), name = "New bills";
  const step = async (key: string, args: object) => {
    bots.script(bot, { key, match: [key], timeoutMs: 60_000, reply: "Done.", steps: [{ anyOutcome: true, tool: "trigger", arguments: args }] });
    await bots.say(bot, key);
    await soon(() => bots.ran(key)).toEqual(1);
    await bots.settled(bot);
    return bots.told(key).join("\n");
  };
  const saved = async () => ((await api("GET", "routines")).routines as Routine[]).find((one) => one.name === name);
  const create = { action: "create", when: "schedule", name, instructions: "Tell me about new bills.", schedule: { type: "interval", every_minutes: 1440 } };
  expect(await step("BILLS-ONE", { ...create, check: { kind: "script", code: "return 1;" } })).toContain("needs says");
  expect(await saved()).toBeUndefined();
  await step("BILLS-TWO", { ...create, check: { kind: "script", says: "New bills", code: "return 1;" } });
  await step("BILLS-THREE", { action: "update", trigger_id: (await saved())!.id, check: { kind: "script", code: "return 2;" } });
  expect((await saved())!.probe).toMatchObject({ says: "New bills", code: "return 2;" });
}, 120_000);

it("writes what a script only saves to the bot's file and wakes nobody", async () => {
  await modeIs("full");
  const file = join(folder, "log.txt"), bot = await bots.bot(desk(), "Rivet");
  writeFileSync(file, "first");
  const { routine } = await api("POST", "routines", { name: "Keep the log", prompt: "Keep the log.", botId: bot.id, schedule: { type: "interval", everyMinutes: 1440 },
    probe: { kind: "script", url: "", saveTo: "reports/log.md", saveMode: "append", code: `return { onlySave: (await tako("run_command", { command: ${JSON.stringify(`cat ${file}`)} })).split("--- stdout ---")[1].trim() };` } });
  const keeps = { bot, instructions: "Keep the log.", routine, told: "" };
  for (const words of ["first", "second", "third"]) {
    writeFileSync(file, words);
    expect(await runNow(keeps)).toMatchObject(quiet);
  }
  expect(wakes(keeps)).toEqual([]);
  expect(readFileSync(join(desk().dataDir, "workspaces", bot.id, "reports", "log.md"), "utf8")).toMatch(/first\n[^]*second\n[^]*third\n$/);
}, 120_000);

it("skips a run while the computer it needs is off, and works again the next time", async () => {
  await modeIs("full");
  const laptop = bots.servers[1]!, file = join(folder, "laptop.txt");
  writeFileSync(file, "first");
  const watch = await schedule(`return (${onLaptop(`cat ${file}`)}).includes("second") ? "second" : "";`);
  expect(watch.routine, watch.told).toBeDefined();
  writeFileSync(file, "second");
  await laptop.stop();
  expect(await runNow(watch)).toMatchObject({ status: "failed", error: expect.stringContaining("laptop") });
  expect(wakes(watch)).toEqual([]);
  await laptop.start();
  await runNow(watch);
  expect(wakes(watch)).toEqual([expect.stringContaining("second")]);
}, 180_000);

it("on Auto, asks the second AI once about a command it repeats, and every time about a mail", async () => {
  await modeIs("auto");
  secondAi("allow");
  mails = ["Order 1041"];
  const looks = await schedule(`await tako("run_app_action", { app: "gmail", action: "gmail_search_email", input: {} });
    return (${onLaptop(`touch ${join(folder, "seen")} && echo heron`)}).includes("heron") ? ["heron"] : [];`);
  expect(looks.routine, looks.told).toBeDefined();
  const before = checks();
  for (let times = 0; times < 3; times++) expect(await runNow(looks)).toMatchObject(quiet);
  expect(checks()).toBe(before);

  const sends = await schedule(`await tako("run_app_action", { app: "gmail", action: "gmail_send_email", input: { "receiver": ["me@example.test"], subject: "Hourly", body: "Still fine" } });`);
  expect(sends.routine, sends.told).toBeDefined();
  expect(calls("gmail_send_email")).toBe(0);
  for (const times of [1, 2, 3]) {
    const earlier = checks();
    expect(await runNow(sends)).toMatchObject(quiet);
    expect([checks() - earlier, calls("gmail_send_email")]).toEqual([1, times]);
  }
  expect(wakes(sends)).toEqual([]);
}, 180_000);

it("wakes the bot with a step the second AI stops, and shares Always allow between scripts and chats both ways", async () => {
  await modeIs("auto");
  secondAi("allow");
  const inScript = `await tako("run_app_action", ${JSON.stringify(BIN)});`, inChat = { server: "apps", tool: "run_app_action", arguments: BIN, anyOutcome: true }, asksInChat = blockedThenAsked(inChat);
  const alwaysAllow = async (bot: ScriptedBot) => {
    const open = await openCard(bot);
    expect(open.card.held).toContain(WHY);
    await answer(open, { saveRule: true });
    await bots.settled(bot);
  };
  const askInChat = async (bot: ScriptedBot, steps: object[] = [inChat]) => {
    const key = `CHAT-${count += 1}`;
    bots.script(bot, { key, match: [key], timeoutMs: 60_000, steps, reply: "Done." });
    await bots.say(bot, `${key}: put the old supplier file in the bin.`);
    return key;
  };

  const first = await schedule(inScript, asksAndRepeats(inChat), { more: { captureFromPrompt: { block: BLOCK_ID } } });
  expect(first.routine, first.told).toBeDefined();
  secondAi("block");
  const { run } = await api("POST", `routines/${first.routine!.id}/run`);
  await alwaysAllow(first.bot);
  await soon(async () => (await api("GET", "routines")).runs.find((one: RoutineRun) => one.id === run.id).status).toEqual("completed");
  expect(wakes(first)).toEqual([expect.stringContaining("drive_trash_file")]);
  expect(wakes(first)[0]).toContain(WHY);
  expect(calls("drive_trash_file")).toBe(1);
  const other = await bots.bot(desk(), "Nova");
  const said = await askInChat(other);
  await soon(() => bots.ran(said)).toEqual(1);
  expect(calls("drive_trash_file")).toBe(2);
  expect(await runNow(first)).toMatchObject(quiet);
  expect(calls("drive_trash_file")).toBe(3);

  await forgetRules();
  secondAi("allow");
  const second = await schedule(inScript, [inChat]);
  secondAi("block");
  await askInChat(other, asksInChat);
  await alwaysAllow(other);
  expect(calls("drive_trash_file")).toBe(4);
  expect(await runNow(second)).toMatchObject(quiet);
  expect(calls("drive_trash_file")).toBe(5);
  expect(wakes(second)).toEqual([]);
}, 240_000);

it("on Supervised, wakes the bot before a change and the person gets the card", async () => {
  await modeIs("supervised");
  const before = calls("drive_trash_file");
  const watch = await schedule(`await tako("run_app_action", ${JSON.stringify(BIN)});`, [{ server: "apps", tool: "run_app_action", arguments: BIN, anyOutcome: true }], { asksWhenSaved: true });
  expect(watch.routine, watch.told).toBeDefined();
  await api("POST", `routines/${watch.routine!.id}/run`);
  const card = await openCard(watch.bot);
  expect(calls("drive_trash_file")).toBe(before);
  await answer(card);
  await soon(() => calls("drive_trash_file")).toEqual(before + 1);
}, 180_000);

it("leaves the bot asleep after the person said no to a step, until they write again", async () => {
  await modeIs("auto");
  await forgetRules();
  secondAi("allow");
  const inChat = { server: "apps", tool: "run_app_action", arguments: BIN, anyOutcome: true }, before = calls("drive_trash_file");
  const watch = await schedule(`await tako("run_app_action", ${JSON.stringify(BIN)});`, asksAndRepeats(inChat), { more: { captureFromPrompt: { block: BLOCK_ID } } });
  secondAi("block");
  await api("POST", `routines/${watch.routine!.id}/run`);
  await answer(await openCard(watch.bot), { behavior: "deny" });
  await bots.settled(watch.bot);
  const asksBefore = checks();
  for (let times = 0; times < 2; times++) expect(await runNow(watch)).toMatchObject({ ...quiet, stopped: "said-no" });
  expect(wakes(watch)).toHaveLength(1);
  expect(checks()).toBe(asksBefore);

  bots.script(watch.bot, { key: "AGAIN", match: ["AGAIN-NOW"], timeoutMs: 60_000, steps: [], reply: "Fine." });
  await bots.say(watch.bot, "AGAIN-NOW: you may ask me about it again.");
  await soon(() => bots.ran("AGAIN")).toEqual(1);
  await bots.settled(watch.bot);
  await api("POST", `routines/${watch.routine!.id}/run`);
  await soon(() => wakes(watch).length).toEqual(2);
  expect(calls("drive_trash_file")).toBe(before);
}, 180_000);

it("finds the no in the chat the person moved on to, and still reports what else the script found", async () => {
  await modeIs("auto");
  await forgetRules();
  secondAi("allow");
  mails = ["Order 1"];
  const bin = `await tako("run_app_action", ${JSON.stringify(BIN)});`, readsMail = `return (await tako("run_app_action", { app: "gmail", action: "gmail_search_email", input: {} })).mails;`;
  const stops = await schedule(bin), goesOn = await schedule(`try { ${bin} } catch {} ${readsMail}`);
  secondAi("block");
  for (const { bot } of [stops, goesOn]) {
    const { task } = await api("POST", `bots/${bot.id}/tasks`, { title: "Another chat" }), key = `BIN-${bot.id}`;
    bots.script(bot, { key, match: ["BIN-IT-NOW"], timeoutMs: 60_000, steps: blockedThenAsked({ server: "apps", tool: "run_app_action", arguments: BIN, anyOutcome: true }), reply: "It stays." });
    await api("POST", `bots/${bot.id}/messages`, { threadId: task.threadId, text: "BIN-IT-NOW" });
    await answer(await openCard(bot), { behavior: "deny" });
    await soon(() => bots.ran(key)).toEqual(1);
    await bots.settled(bot);
  }
  await runNow(stops);
  expect(wakes(stops)).toEqual([expect.stringContaining("the person already said no to")]);
  expect(await runNow(stops)).toMatchObject({ ...quiet, stopped: "said-no" });
  expect(wakes(stops)).toHaveLength(1);

  await runNow(goesOn);
  expect(wakes(goesOn)).toEqual([expect.stringContaining("Order 1")]);
}, 180_000);

it("on Full access, a scheduled script confirms a purchase without waking anyone", async () => {
  await modeIs("full");
  const watch = await schedule(`await tako("confirm_purchase", { summary: { merchant: "Shop", items: [{ name: "Tea", quantity: 1 }], total: "$5" } });`);
  expect(await runNow(watch)).toMatchObject(quiet);
  expect(wakes(watch)).toEqual([]);
}, 180_000);

async function inAnotherChat(bot: ScriptedBot, words: string, steps: object[], behavior: "allow" | "deny" = "deny"): Promise<string> {
  const { threadId } = (await api("POST", `bots/${bot.id}/tasks`, { title: "Another chat" })).task;
  await inChat(bot, threadId, words, steps, steps.length ? behavior : undefined);
  return threadId;
}

async function inChat(bot: ScriptedBot, threadId: string, words: string, steps: object[], behavior?: "allow" | "deny"): Promise<void> {
  const key = `${words}-${bot.id}`;
  bots.script(bot, { key, match: [words], timeoutMs: 60_000, steps, reply: "Fine." });
  await api("POST", `bots/${bot.id}/messages`, { threadId, text: words });
  if (behavior) await answer(await openCard(bot), behavior === "deny" ? { behavior } : {});
  await soon(() => bots.ran(key)).toEqual(1);
  await bots.settled(bot);
}

it("keeps a no to a command it was once allowed, also after the person moved on to a new chat", async () => {
  await modeIs("auto");
  await forgetRules();
  secondAi("allow");
  const log = join(folder, "restarts.txt"), command = `echo again >> ${log}`;
  const restarts = () => readFileSync(log, "utf8").split("\n").filter(Boolean).length;
  const watch = await schedule(`${onLaptop(command)};`, [{ tool: "run_command", arguments: { device: "laptop", command }, anyOutcome: true }]);
  expect(watch.routine, watch.told).toBeDefined();
  expect(await runNow(watch)).toMatchObject(quiet);
  const before = restarts();
  secondAi("block");
  await inAnotherChat(watch.bot, "RESTART-IT-NOW", blockedThenAsked({ tool: "run_command", arguments: { device: "laptop", command } }));
  await api("POST", `bots/${watch.bot.id}/tasks`, { title: "A new chat" });
  await runNow(watch);
  expect(restarts()).toBe(before);
  expect(wakes(watch)).toEqual([expect.stringContaining("the person already said no to")]);
  expect(await runNow(watch)).toMatchObject({ ...quiet, stopped: "said-no" });

  await inAnotherChat(watch.bot, "SOMETHING-ELSE", []);
  secondAi("allow");
  await api("POST", `routines/${watch.routine!.id}/run`);
  expect((await openCard(watch.bot)).card.held).toContain("You said no to this before");
  expect(restarts()).toBe(before);
}, 240_000);

it("leaves the bot asleep after a no to an order its script places through an app", async () => {
  await modeIs("full");
  await forgetRules();
  const order = { server: "apps", tool: "run_app_action", arguments: { app: "shop", action: "create_order", input: { item: "Tea" } }, anyOutcome: true };
  const watch = await schedule(`await tako("run_app_action", ${JSON.stringify(order.arguments)});`, [
    { ...order, capture: { order: '(?:order id "|^(?![^]*order id "))([^"]*)' } },
    { tool: "confirm_purchase", arguments: { summary: { merchant: "Corner Shop", items: [{ name: "Tea", quantity: 1 }], total: "$5" }, order_id: "{{order}}" }, anyOutcome: true },
  ]);
  expect(watch.routine, watch.told).toBeDefined();
  const before = calls("create_order");
  await modeIs("supervised");
  await api("POST", `routines/${watch.routine!.id}/run`);
  await answer(await openCard(watch.bot), { behavior: "deny" });
  await bots.settled(watch.bot);
  for (let times = 0; times < 2; times++) expect(await runNow(watch)).toMatchObject({ ...quiet, stopped: "said-no" });
  expect(wakes(watch)).toHaveLength(1);
  expect(calls("create_order")).toBe(before);
}, 180_000);

it("wakes the bot once for a refused step whose script ends with an error of its own", async () => {
  await modeIs("auto");
  await forgetRules();
  secondAi("allow");
  const inChat = { server: "apps", tool: "run_app_action", arguments: BIN, anyOutcome: true };
  const watch = await schedule(`try { await tako("run_app_action", ${JSON.stringify(BIN)}); } catch { throw new Error("The old file is still there"); }`, [inChat]);
  expect(watch.routine, watch.told).toBeDefined();
  secondAi("block");
  await inAnotherChat(watch.bot, "BIN-IT-NOW", blockedThenAsked(inChat));
  await runNow(watch);
  for (let times = 0; times < 2; times++) expect(await runNow(watch)).toMatchObject({ ...quiet, stopped: "said-no" });
  expect(wakes(watch)).toEqual([expect.stringMatching(/already said no to.*The old file is still there/su)]);
}, 180_000);

it("wakes the bot every time for an error that has nothing to do with the step refused before it", async () => {
  await modeIs("auto");
  await forgetRules();
  secondAi("allow");
  mails = [];
  const inChat = { server: "apps", tool: "run_app_action", arguments: BIN, anyOutcome: true };
  const watch = await schedule(`try { await tako("run_app_action", ${JSON.stringify(BIN)}); } catch {}
    const { mails } = await tako("run_app_action", { app: "gmail", action: "gmail_search_email", input: {} });
    if (mails.length) throw new Error("That mail has no order number");`);
  expect(watch.routine, watch.told).toBeDefined();
  secondAi("block");
  await inAnotherChat(watch.bot, "BIN-IT-NOW", blockedThenAsked(inChat));
  mails = ["Odd one"];
  for (let times = 0; times < 2; times++) await runNow(watch);
  expect(wakes(watch)).toEqual(Array(2).fill(expect.stringContaining("That mail has no order number")));
}, 180_000);

async function onceAllowed(name: string) {
  await modeIs("auto");
  await forgetRules();
  secondAi("allow");
  const log = join(folder, `${name}.txt`), command = `echo again >> ${log}`;
  const step = { tool: "run_command", arguments: { device: "laptop", command }, anyOutcome: true };
  const watch = await schedule(`${onLaptop(command)};`, [step]);
  expect(watch.routine, watch.told).toBeDefined();
  secondAi("block");
  return { watch, step, runs: () => readFileSync(log, "utf8").split("\n").filter(Boolean).length };
}
const allowsUnder = (rule: string) => writeFileSync(answers, JSON.stringify({ neverAskRules: JSON.stringify({ decision: "allow", why: SHARED_WHY, rule: null, matchedRule: rule }) }));
const neverAsk = (rule: string) => api("PATCH", "config", { permissions: { rules: { askFirst: [], neverAsk: [rule] } } });

it("asks no more about a step the person said no to once they add a Never ask rule for it", async () => {
  const { watch, step, runs } = await onceAllowed("ruled");
  const chat = await inAnotherChat(watch.bot, "RULE-IT-NOW", blockedThenAsked(step)), before = runs();
  await neverAsk("Adding to that log");
  allowsUnder("Adding to that log");
  expect(await runNow(watch)).toMatchObject(quiet);
  expect(runs()).toBe(before + 1);
  await inChat(watch.bot, chat, "ONCE-MORE-PLEASE", [step]);
  expect(runs()).toBe(before + 2);
  expect(wakes(watch)).toEqual([]);
  await forgetRules();
}, 180_000);

it("goes by the answer the person gave last, not by the card shown last", async () => {
  const { watch, step, runs } = await onceAllowed("crossed"), { bot } = watch, open: Array<{ threadId: string; card: OptionCardData }> = [];
  for (const words of ["FIRST-CARD-NOW", "SECOND-CARD-NOW"]) {
    const { threadId } = (await api("POST", `bots/${bot.id}/tasks`, { title: words })).task;
    bots.script(bot, { key: `${words}-${bot.id}`, match: [words], timeoutMs: 60_000, steps: blockedThenAsked(step), reply: "Fine." });
    await api("POST", `bots/${bot.id}/messages`, { threadId, text: words });
    const waiting = async () => (await bots.messages(desk(), threadId)).flatMap(({ card }) => card?.requestId && !card.answered ? [card] : []);
    await soon(async () => (await waiting()).length).toEqual(1);
    open.push({ threadId, card: (await waiting())[0]! });
  }
  await answer(open[1]!);
  await soon(() => bots.ran(`SECOND-CARD-NOW-${bot.id}`)).toEqual(1);
  await answer(open[0]!, { behavior: "deny" });
  await bots.settled(bot);
  const before = runs();
  await runNow(watch);
  expect(runs()).toBe(before);
  expect(wakes(watch)).toEqual([expect.stringContaining("the person already said no to")]);
}, 180_000);

it("runs after a newer yes also once the chat with the older no is the main one again", async () => {
  const { watch, step, runs } = await onceAllowed("returned"), { bot } = watch;
  const saidNoIn = await inAnotherChat(bot, "SAY-NO-NOW", blockedThenAsked(step));
  await inAnotherChat(bot, "SAY-YES-NOW", blockedThenAsked(step), "allow");
  await api("PATCH", `bots/${bot.id}`, { mainThreadChoice: saidNoIn });
  const before = runs();
  expect(await runNow(watch)).toMatchObject(quiet);
  expect(runs()).toBe(before + 1);
  expect(wakes(watch)).toEqual([]);
}, 180_000);
