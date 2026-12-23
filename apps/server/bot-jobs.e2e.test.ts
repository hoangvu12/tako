import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { LinkedServer } from "./testing/linked-servers.ts";
import { launchScriptedBots, type ScriptedBot, type ScriptedBots, soon } from "./testing/scripted-bots.ts";

let bots: ScriptedBots;
let server: LinkedServer;

const ask = (to: ScriptedBot, title: string, message: string, more: object = {}) => ({ arguments: { bot_ids: [to.id], title, message, ...more } });
const ended = { match: ["Read it with assignment_status"], repeat: true, reply: "Read it." };
const pair = async (name: string, level?: "ask"): Promise<[ScriptedBot, ScriptedBot]> => [await bots.bot(server, `${name} Desk`), await bots.bot(server, `${name} Press`, level)];
const states = async (bot: ScriptedBot) => Object.fromEntries((await bots.jobLines(bot)).map((line) => [line.title, line.state]));
const jobId = async (bot: ScriptedBot, title: string) => (await bots.jobLines(bot)).find((line) => line.title === title)!.id;

beforeAll(async () => {
  bots = await launchScriptedBots(["desktop-d"]);
  server = bots.servers[0]!;
}, 120_000);

afterAll(async () => { await bots?.close(); }, 60_000);

it.concurrent("keeps two requests and a change in one conversation, as two jobs with the right answer each", async () => {
  const [desk, press] = await pair("Two");
  bots.script(desk,
    { key: "two-ask", match: ["TWO-GO"], steps: [ask(press, "Menu", "TWO-MENU: print the menu"), ask(press, "Card", "TWO-CARD: print the card")], reply: "Asked." },
    { key: "two-read", ...ended });
  bots.script(press,
    { key: "two-menu", match: ["TWO-MENU"], readyFile: bots.gate("menu-runs"), gateFile: bots.gate("menu"), echoSteered: true, reply: "Menu printed" },
    { key: "two-card", match: ["TWO-CARD"], reply: "Card printed" });
  await bots.say(desk, "TWO-GO");
  await bots.reached("menu-runs");
  const menu = await jobId(desk, "Menu");
  bots.script(desk, { key: "two-change", match: ["TWO-BLUE"], steps: [{ arguments: { job: menu, message: "TWO-CHANGE: on blue paper" } }], reply: "Told them." });
  await bots.say(desk, "TWO-BLUE");
  await soon(() => bots.ran("two-change")).toEqual(1);
  bots.open("menu");

  await soon(() => bots.answers(desk).length).toEqual(2);
  const answers = bots.answers(desk);
  expect(answers.find((answer) => answer.startsWith("Menu printed"))).toContain("TWO-CHANGE: on blue paper");
  expect(answers).toContain("Card printed");
  expect(await states(desk)).toEqual({ Menu: "replied", Card: "replied" });
  expect(await states(press)).toEqual({ Menu: "replied", Card: "replied" });

  const halves = await bots.half(press, desk);
  expect(halves).toHaveLength(1);
  const rows = (await bots.messages(server, halves[0]!.threadId)).filter((row) => row.jobPart && !row.forModel);
  const card = await jobId(desk, "Card");
  expect(rows.filter((row) => row.jobPart!.id === menu).map((row) => row.jobPart!.part)).toEqual(["request", "change", "answer"]);
  expect(rows.filter((row) => row.jobPart!.id === card).map((row) => row.jobPart!.part)).toEqual(["request", "answer"]);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("asks in words, takes the answer as part of the same job, and does an ended one again as a new job", async () => {
  const [desk, press] = await pair("Ask");
  bots.script(desk,
    { key: "ask-go", match: ["ASK-GO"], steps: [ask(press, "Poster", "ASK-POSTER: print the poster")], reply: "Asked." },
    { key: "ask-question", match: ["is blocked on a question"], reply: "I'll find out." },
    { key: "ask-read", ...ended });
  bots.script(press,
    { key: "ask-poster", match: ["ASK-POSTER"], reply: "NEEDS INPUT: Which paper?" },
    { key: "ask-matte", match: ["ASK-MATTE"], reply: "Printed on matte." },
    { key: "ask-again", match: ["ASK-BIGGER"], reply: "Printed bigger." });
  await bots.say(desk, "ASK-GO");
  await soon(() => bots.ran("ask-question")).toEqual(1);
  const poster = await jobId(desk, "Poster");
  bots.script(desk, { key: "ask-answer", match: ["ASK-TELL"], steps: [{ arguments: { job: poster, message: "ASK-MATTE: matte paper" } }], reply: "Told them." });
  await bots.say(desk, "ASK-TELL");
  await soon(() => bots.answers(desk)).toEqual(["Printed on matte."]);
  expect(await states(desk)).toEqual({ Poster: "replied" });

  bots.script(desk, { key: "ask-redo", match: ["ASK-REDO"], steps: [{ arguments: { job: poster, message: "ASK-BIGGER: twice the size" } }], reply: "Sent." });
  await bots.say(desk, "ASK-REDO");
  await soon(() => bots.answers(desk)).toEqual(["Printed on matte.", "Printed bigger."]);
  const lines = await bots.jobLines(desk);
  expect(lines.map((line) => [line.title, line.state, line.redoOf])).toEqual([["Poster", "replied", undefined], ["Poster", "replied", poster]]);
  expect(await bots.half(press, desk)).toHaveLength(1);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("leaves a permission card open when the asking bot sends more to the job", async () => {
  const [desk, press] = await pair("Card", "ask");
  bots.script(desk,
    { key: "perm-go", match: ["PERM-GO"], steps: [ask(press, "Export", "PERM-EXPORT: remove the old export")], reply: "Asked." },
    { key: "perm-read", ...ended });
  bots.script(press, { key: "perm-export", match: ["PERM-EXPORT"], approve: { tool_name: "Bash", input: { command: "rm -rf old-export" } }, echoSteered: true, reply: "Removed", replyIfDenied: "Not removed" });
  await bots.say(desk, "PERM-GO");
  await soon(() => states(desk)).toEqual({ Export: "needs-ok" });
  const line = (await bots.jobLines(desk))[0]!, [half] = await bots.half(press, desk);
  expect(line.at).toMatchObject({ botId: press.id, threadId: half!.threadId });
  bots.script(desk, { key: "perm-more", match: ["PERM-MORE"], steps: [{ arguments: { job: line.id, message: "PERM-OTHER: use another file" } }], reply: "Told them." });
  await bots.say(desk, "PERM-MORE");
  await soon(() => bots.ran("perm-more")).toEqual(1);
  expect(await states(desk)).toEqual({ Export: "needs-ok" });
  const card = (await bots.messages(server, half!.threadId)).find((row) => row.id === line.at!.messageId)!.card!;
  expect(card.answered).toBeUndefined();

  expect((await bots.api(server, "POST", `threads/${half!.threadId}/respond`, { requestId: card.requestId, behavior: "allow" })).status).toBe(200);
  await soon(() => bots.answers(desk)).toEqual([expect.stringMatching(/^Removed.*PERM-OTHER: use another file/s)]);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("shows the person where a question waits, and takes the asking bot's words as its answer", async () => {
  const [desk, press] = await pair("Size", "ask");
  bots.script(desk,
    { key: "size-go", match: ["SIZE-GO"], steps: [ask(press, "Banner", "SIZE-BANNER: print the banner")], reply: "Asked." },
    { key: "size-waits", match: ["waiting on"], reply: "It waits on you." },
    { key: "size-read", ...ended });
  bots.script(press,
    { key: "size-banner", match: ["SIZE-BANNER"], reply: "NEEDS INPUT: How long?" },
    { key: "size-long", match: ["SIZE-TWO"], reply: "Printed two metres." });
  await bots.say(desk, "SIZE-GO");
  await soon(() => states(desk)).toEqual({ Banner: "needs-answer" });
  const line = (await bots.jobLines(desk))[0]!, [half] = await bots.half(press, desk);
  const asked = async () => (await bots.messages(server, half!.threadId)).find((row) => row.id === line.at!.messageId)!;
  expect(line.at).toMatchObject({ botId: press.id, threadId: half!.threadId });
  expect((await asked()).jobPart).toEqual({ id: line.id, part: "question" });
  expect([(await bots.jobLines(press))[0]!.at!.label, line.at!.label]).toEqual(["How long?", undefined]);
  bots.script(desk, { key: "size-tell", match: ["SIZE-TELL"], steps: [{ arguments: { job: line.id, message: "SIZE-TWO: two metres" } }], reply: "Told them." });
  await soon(async () => [bots.ran("size-waits"), (await bots.tasks(desk))[0]!.busy ?? false]).toEqual([1, false]);
  await bots.say(desk, "SIZE-TELL");
  await soon(() => bots.answers(desk)).toEqual(["Printed two metres."]);
  expect(await states(desk)).toEqual({ Banner: "replied" });
  expect((await asked()).card).toMatchObject({ answered: "answer", answeredBy: { kind: "bot", name: "Size Desk" } });
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("stops one job from the asking chat: the other goes on, and the asking bot isn't started for the stopped one", async () => {
  const [desk, press] = await pair("Stop");
  bots.script(desk,
    { key: "stop-go", match: ["STOP-GO"], steps: [ask(press, "Flyer", "STOP-FLYER: print the flyer"), ask(press, "Badge", "STOP-BADGE: print the badge")], reply: "Asked." },
    { key: "stop-read", ...ended });
  bots.script(press,
    { key: "stop-flyer", match: ["STOP-FLYER"], steps: [{ tool: "start_thread", arguments: { title: "Flyer page", message: "STOP-PART: draw it" } }], reply: "I've started a subagent." },
    { key: "stop-part", match: ["STOP-PART"], readyFile: bots.gate("flyer-part"), gateFile: bots.gate("never"), reply: "Never said." },
    { key: "stop-badge", match: ["STOP-BADGE"], readyFile: bots.gate("badge-runs"), gateFile: bots.gate("badge"), reply: "Badge printed." });
  await bots.say(desk, "STOP-GO");
  await Promise.all([bots.reached("flyer-part"), bots.reached("badge-runs")]);
  const flyer = await jobId(desk, "Flyer");
  expect((await bots.api(server, "POST", `bots/${desk.id}/bot-jobs/${flyer}/stop`)).status).toBe(200);
  await soon(() => states(desk)).toEqual({ Flyer: "stopped", Badge: "working" });
  expect((await bots.jobLines(desk)).find((line) => line.id === flyer)!.stoppedBy).toEqual({ kind: "person" });
  const [half] = await bots.half(press, desk);
  await soon(async () => (await bots.messages(server, half!.threadId)).flatMap((row) => row.opened ?? []).map((one) => [one.title, one.state])).toEqual([["Flyer page", "stopped"]]);
  expect((await bots.tasks(press)).find((task) => task.title === "Flyer page")!.busy).toBeFalsy();
  bots.open("badge");

  await soon(() => bots.answers(desk)).toEqual(["Badge printed."]);
  await bots.settled(desk);
  expect(bots.ran("stop-read")).toBe(1);
  expect(await states(desk)).toEqual({ Flyer: "stopped", Badge: "replied" });
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("takes the person's answer from the working bot's own chat, by the job's id", async () => {
  const [desk, press] = await pair("Own");
  bots.script(desk,
    { key: "own-go", match: ["OWN-GO"], steps: [ask(press, "Colour", "OWN-COLOUR: ask your person which colour")], reply: "Asked." },
    { key: "own-question", match: ["is blocked on a question"], reply: "They'll say." },
    { key: "own-read", ...ended });
  bots.script(press, { key: "own-colour", match: ["OWN-COLOUR"], reply: "NEEDS INPUT: Which colour?" });
  await bots.say(desk, "OWN-GO");
  await soon(() => bots.ran("own-question")).toEqual(1);
  const colour = await jobId(press, "Colour");
  bots.script(press, { key: "own-told", match: ["OWN-GREEN"], steps: [{ tool: "list_threads" }, { arguments: { job: colour, message: "Green, they said." } }], reply: "Passed on." });
  await bots.say(press, "OWN-GREEN: that one in green");

  await soon(() => bots.answers(desk)).toEqual(["Green, they said."]);
  expect(bots.prompt("own-told")).toContain(`[Job ${colour} from Own Desk: \\"Colour\\"`);
  expect(await states(desk)).toEqual({ Colour: "replied" });
  const [half] = await bots.half(press, desk);
  expect((await bots.messages(server, half!.threadId)).filter((row) => row.jobPart?.part === "answer" && !row.forModel).map((row) => row.text)).toEqual(["Green, they said."]);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("gives the asking bot its own copy of every file, and overwrites none of an earlier job with the same title", async () => {
  const [desk, press] = await pair("Copies");
  const flyer = bots.file(press, "flyer.txt", "First flyer.");
  bots.script(desk,
    { key: "copies-go", match: ["COPIES-GO"], steps: [ask(press, "Flyer", "COPIES-FLYER: draw it")], reply: "Asked." },
    { key: "copies-again", match: ["COPIES-AGAIN"], steps: [ask(press, "Flyer", "COPIES-ASK: ask your person first")], reply: "Asked." },
    { key: "copies-question", match: ["is blocked on a question"], reply: "They'll say." },
    { key: "copies-read", ...ended });
  bots.script(press,
    { key: "copies-flyer", match: ["COPIES-FLYER"], steps: [{ tool: "attach_file", arguments: { path: flyer } }], reply: "Drawn." },
    { key: "copies-ask", match: ["COPIES-ASK"], reply: "NEEDS INPUT: Which one?" });
  await bots.say(desk, "COPIES-GO");
  await soon(() => bots.answers(desk).length).toEqual(1);
  bots.file(press, "flyer.txt", "Second flyer.");
  await bots.say(desk, "COPIES-AGAIN");
  await soon(() => bots.ran("copies-question")).toEqual(1);
  const second = (await bots.jobLines(press)).at(-1)!.id;
  bots.script(press, { key: "copies-own", match: ["COPIES-OWN"], steps: [{ arguments: { job: second, message: "This one.", files: [flyer] } }], reply: "Passed on." });
  await bots.say(press, "COPIES-OWN");

  await soon(() => bots.answers(desk).length).toEqual(2);
  const folder = join(server.dataDir, "workspaces", desk.id, "from-bots");
  expect(bots.answers(desk).map((answer) => bots.copies(answer))).toEqual([{ [join(folder, "Flyer", "flyer.txt")]: "First flyer." }, { [join(folder, "Flyer 2", "flyer.txt")]: "Second flyer." }]);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("finds the subagent of a job from the working bot's own chat, and brings what it then makes back there once the job is done", async () => {
  const [desk, press] = await pair("That");
  bots.script(desk, { key: "that-go", match: ["THAT-GO"], steps: [ask(press, "Banner", "THAT-BANNER: make it")], reply: "Asked." }, { key: "that-read", ...ended });
  bots.script(press,
    { key: "that-banner", match: ["THAT-BANNER"], steps: [{ tool: "start_thread", arguments: { title: "Banner work", message: "THAT-WORK: draw it" } }], reply: "I've started a subagent." },
    { key: "that-work", match: ["THAT-WORK"], reply: "A blue banner." },
    { key: "that-done", match: ["#Banner work finished"], reply: "The banner is blue." });
  await bots.say(desk, "THAT-GO");
  await soon(() => bots.answers(desk)).toEqual(["The banner is blue."]);
  const work = (await bots.tasks(press)).find((task) => task.title === "Banner work")!;
  bots.script(press,
    { key: "that-one", match: ["THAT-ONE"], steps: [{ tool: "list_threads" }, { tool: "message_thread", arguments: { thread_id: work.threadId, message: "THAT-RED: make it red" } }], reply: "On it." },
    { key: "that-red", match: ["THAT-RED"], reply: "A red banner." },
    { key: "that-red-done", match: ["A red banner."], reply: "It is red now." });
  await bots.say(press, "THAT-ONE: make that one red");

  await soon(async () => (await bots.messages(server, press.threadId)).filter((row) => row.role === "bot" && row.kind === "text").map((row) => row.text).slice(1)).toEqual(["On it.", "It is red now."]);
  expect(bots.answers(desk)).toEqual(["The banner is blue."]);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("has a job's subagents work in the asking bot's project folder, or in a worktree of it", async () => {
  const [desk, press] = await pair("Site"), site = bots.gate("site");
  const git = (...args: string[]) => execFileSync("git", ["-C", site, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();
  mkdirSync(site);
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "first");
  expect((await bots.api(server, "PATCH", `bots/${desk.id}`, { cwd: site })).status).toBe(200);
  bots.script(desk,
    { key: "site-go", match: ["SITE-GO"], steps: [ask(press, "Menu", "SITE-MENU: add it"), ask(press, "Footer", "SITE-FOOTER: add it", { isolation: "worktree" })], reply: "Asked." },
    { key: "site-read", ...ended });
  bots.script(press, ...["Menu", "Footer"].flatMap((title) => [
    { key: `site-${title}`, match: [`SITE-${title.toUpperCase()}`], steps: [{ tool: "start_thread", arguments: { title: `${title} part`, message: `Make the ${title}.` } }], reply: "I've started a subagent." },
    { key: `site-${title}-part`, match: [`Make the ${title}.`], writeFiles: { [`${title}.txt`]: title }, reply: "Made." },
    { key: `site-${title}-done`, match: [`#${title} part finished`], reply: `${title} added.` }]));
  await bots.say(desk, "SITE-GO");

  await soon(() => bots.answers(desk).sort()).toEqual(["Footer added.", "Menu added."]);
  expect([existsSync(join(site, "Menu.txt")), existsSync(join(site, "Footer.txt"))]).toEqual([true, false]);
  const apart = (await bots.tasks(press)).find((task) => task.title === "Footer part")!.cwd!;
  expect(readFileSync(join(apart, "Footer.txt"), "utf8")).toBe("Footer");
  expect(git("worktree", "list")).toContain(apart);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("keeps a chat between two bots while a job in it waits, and ends the job when the working bot is deleted", async () => {
  const [desk, press] = await pair("Gone");
  bots.script(desk, { key: "gone-go", match: ["GONE-GO"], steps: [ask(press, "Poster", "GONE-POSTER: print it")], reply: "Asked." });
  bots.script(press,
    { key: "gone-job", match: ["GONE-POSTER"], steps: [{ tool: "start_thread", arguments: { title: "Ink", message: "GONE-INK: mix it" } }], reply: "I've started a subagent." },
    { key: "gone-ink", match: ["GONE-INK"], readyFile: bots.gate("ink-runs"), gateFile: bots.gate("ink"), reply: "Mixed." });
  await bots.say(desk, "GONE-GO");
  await bots.reached("ink-runs");
  const [half] = await bots.half(press, desk);
  await soon(async () => (await bots.tasks(press)).find((task) => task.threadId === half!.threadId)!.busy).toEqual(false);

  expect(await bots.api(server, "DELETE", `bots/${press.id}/tasks/${half!.threadId}`)).toEqual({ status: 409, body: { error: "a job in this chat is still open: stop the job first" } });
  expect(await states(desk)).toEqual({ Poster: "working" });

  expect((await bots.api(server, "DELETE", `bots/${press.id}`)).status).toBe(200);
  await soon(() => states(desk)).toEqual({ Poster: "stopped" });
  await bots.settled(desk);
  expect(bots.unplanned(desk)).toEqual([]);
}, 120_000);

it.concurrent("keeps a job from work a webhook started in a conversation of its own between the two bots", async () => {
  const [desk, press] = await pair("Hook");
  bots.script(desk,
    { key: "hook-own", match: ["HOOK-OWN"], steps: [ask(press, "Menu", "HOOK-MENU: print it")], reply: "Asked." },
    { key: "hook-run", match: ["HOOK-RUN"], steps: [ask(press, "Order", "HOOK-ORDER: note it")], reply: "Asked." },
    { key: "hook-read", ...ended });
  bots.script(press, { key: "hook-menu", match: ["HOOK-MENU"], reply: "Printed." }, { key: "hook-order", match: ["HOOK-ORDER"], reply: "Noted." });
  await bots.say(desk, "HOOK-OWN");
  await bots.fireWebhook(desk, "HOOK-RUN: pass it on");

  await soon(() => bots.answers(desk).sort()).toEqual(["Noted.", "Printed."]);
  const asked = await Promise.all((await bots.half(press, desk)).map(async ({ threadId }) => (await bots.messages(server, threadId)).filter((row) => row.jobPart?.part === "request").map((row) => row.text)));
  expect(asked.sort()).toEqual([["HOOK-MENU: print it"], ["HOOK-ORDER: note it"]]);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("lets the person read a chat between two bots, but not write in it", async () => {
  const [desk, press] = await pair("Read");
  bots.script(desk, { key: "read-go", match: ["READ-GO"], steps: [ask(press, "Note", "READ-NOTE: say hello")], reply: "Asked." }, { key: "read-read", ...ended });
  bots.script(press, { key: "read-note", match: ["READ-NOTE"], reply: "Hello." });
  await bots.say(desk, "READ-GO");
  await soon(() => bots.answers(desk)).toEqual(["Hello."]);
  const { threadId } = (await bots.half(press, desk))[0]!;
  const before = await bots.messages(server, threadId);
  const request = before.find((row) => row.jobPart?.part === "request")!;
  const send = (path: string, body: object) => bots.api(server, "POST", `bots/${press.id}/${path}`, { threadId, ...body });
  const refused = await Promise.all([
    send("messages", { text: "Say it again" }),
    send("messages", { text: "Say it again", mode: "goal" }),
    send(`messages/${request.id}/edit`, { text: "Say goodbye" }),
    send(`messages/${request.id}/truncate`, {}),
    send("active-branch", { messageId: request.id }),
    send("clear", {}),
  ]);
  expect(refused.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403, 403]);
  expect(await bots.messages(server, threadId)).toEqual(before);
  expect((await bots.tasks(press)).find((task) => task.threadId === threadId)!.unread).toBeFalsy();
}, 120_000);

it.concurrent.each([
  { name: "Raise", asker: { approvalMode: "full", chiefOfStaff: true }, own: "ask", inJob: "bypassPermissions", after: "default" },
  { name: "Lower", asker: { approvalMode: "ask" }, own: "full", inJob: "default", after: "bypassPermissions" },
] as const)("runs a job's subagent at the level the job has, and at the working bot's own once the job is done ($name)", async ({ name, asker, own, inJob, after }) => {
  const desk = await bots.bot(server, `${name} Desk`), press = await bots.bot(server, `${name} Press`, own), id = name.toUpperCase();
  expect((await bots.api(server, "PATCH", `bots/${desk.id}`, { ...asker, applyToAllThreads: true })).status).toBe(200);
  bots.script(desk, { key: `${name}-go`, match: [`${id}-GO`], steps: [ask(press, "Roof", `${id}-ROOF: build it`)], reply: "Asked." }, { key: `${name}-read`, ...ended });
  bots.script(press,
    { key: `${name}-roof`, match: [`${id}-ROOF`], steps: [{ tool: "start_thread", arguments: { title: "Beams", message: `${id}-BEAMS: cut them` } }], reply: "I've started a subagent." },
    { key: `${name}-beams`, match: [`${id}-BEAMS`], reply: "Cut." },
    { key: `${name}-done`, match: ["#Beams finished"], repeat: true, reply: "The roof is on." });
  await bots.say(desk, `${id}-GO`);
  await soon(() => bots.answers(desk)).toEqual(["The roof is on."]);
  const beams = (await bots.tasks(press)).find((task) => task.title === "Beams")!.threadId;
  bots.script(press,
    { key: `${name}-more`, match: [`${id}-MORE`], steps: [{ tool: "message_thread", arguments: { thread_id: beams, message: `${id}-LONGER: longer ones` } }], reply: "On it." },
    { key: `${name}-longer`, match: [`${id}-LONGER`], reply: "Cut longer." });
  await bots.say(press, `${id}-MORE`);

  await soon(() => bots.ran(`${name}-longer`)).toEqual(1);
  expect(bots.levels(`${name}-beams`, `${name}-longer`)).toEqual([inJob, after]);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it("lets a chat-app conversation reach only the jobs asked in it, not those of the person's own chat", async () => {
  const [desk, press] = await pair("Phone");
  const chat = (await bots.api(server, "POST", `bots/${desk.id}/tasks`, { title: "Phone chat" })).body.task.threadId;
  await server.stop();
  writeFileSync(join(server.dataDir, "messenger-state.json"), JSON.stringify({ version: 1, pending: [], offsets: {}, knocks: [], offers: [], listening: [],
    conversations: { [`telegram:${desk.id}:555`]: { botId: desk.id, platform: "telegram", chatId: "555", threadId: chat, createdAt: Date.now() } } }));
  await server.start();
  bots.script(desk, { key: "phone-go", match: ["PHONE-GO"], steps: [ask(press, "Salaries", "PHONE-SALARIES: list them"), ask(press, "Rota", "PHONE-ROTA: write it")], reply: "Asked." }, { key: "phone-read", ...ended });
  bots.script(press,
    { key: "phone-salaries", match: ["PHONE-SALARIES"], reply: "Ann earns 100." },
    { key: "phone-rota", match: ["PHONE-ROTA"], readyFile: bots.gate("rota-runs"), gateFile: bots.gate("rota"), echoSteered: true, reply: "Rota written." },
    { key: "phone-hours", match: ["PHONE-HOURS"], reply: "Nine to five." });
  await bots.say(desk, "PHONE-GO");
  await bots.reached("rota-runs");
  await soon(() => states(desk)).toEqual({ Salaries: "replied", Rota: "working" });
  const salaries = await jobId(desk, "Salaries"), rota = await jobId(desk, "Rota");
  const tried = (tool: string, args: object) => ({ tool, arguments: args, anyOutcome: true });
  bots.script(desk, { key: "phone-tries", match: ["PHONE-WHO"], steps: [
    tried("list_threads", {}), tried("assignment_status", { id: salaries }), tried("assignment_control", { id: salaries, action: "read" }),
    tried("coordinate_bots", { job: rota, message: "Also mine" }), tried("assignment_control", { id: rota, action: "cancel", message: "Stop" }),
    ask(press, "Hours", "PHONE-HOURS: when are you open?"),
  ], reply: "Let me ask." });
  expect((await bots.api(server, "POST", `bots/${desk.id}/messages`, { threadId: chat, text: "PHONE-WHO: what do they earn?" })).status).toBe(202);

  await soon(() => bots.ran("phone-tries")).toEqual(1);
  expect(bots.told("phone-tries").slice(0, 5).join("\n")).not.toMatch(/earns|Rota|Salaries|has it in the turn/);
  expect(await states(desk)).toEqual({ Salaries: "replied", Rota: "working" });
  bots.open("rota");
  await soon(() => bots.answers(desk)).toEqual(["Ann earns 100.", "Rota written.", "Nine to five."]);
  const hours = (await bots.messages(server, chat)).find((row) => row.botJob?.title === "Hours")!.botJob!.id;
  bots.script(desk, { key: "phone-own", match: ["PHONE-OWN"], steps: [tried("assignment_control", { id: hours, action: "read" })], reply: "Nine to five." });
  expect((await bots.api(server, "POST", `bots/${desk.id}/messages`, { threadId: chat, text: "PHONE-OWN: and your hours?" })).status).toBe(202);
  await soon(() => bots.told("phone-own")).toEqual([expect.stringContaining("Nine to five.")]);
}, 180_000);
