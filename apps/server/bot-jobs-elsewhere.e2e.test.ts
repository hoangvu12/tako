import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { DEVICE_THREAD_CARD } from "../../packages/shared/ask-first.ts";
import { OUTSIDE_STAYS_HERE } from "./host/outside-lineage.ts";
import type { LinkedServer } from "./testing/linked-servers.ts";
import { launchScriptedBots, type ScriptedBot, type ScriptedBots, soon } from "./testing/scripted-bots.ts";
import { openSse } from "./testing/sse.ts";

let bots: ScriptedBots;
let here: LinkedServer;
let there: LinkedServer;

const ask = (to: ScriptedBot, title: string, message: string) => ({ arguments: { bot_ids: [to.id], title, message } });
const ended = { match: ["Read it with assignment_status"], repeat: true, reply: "Read it." };
const states = async (bot: ScriptedBot) => Object.fromEntries((await bots.jobLines(bot)).map((line) => [line.title, line.state]));
const start = (title: string, message: string, device?: string) => ({ tool: "start_thread", arguments: { title, message, ...(device ? { device } : {}) } });
const jobId = async (bot: ScriptedBot, title: string) => (await bots.jobLines(bot)).find((line) => line.title === title)!.id;

async function pair(name: string, level?: "ask"): Promise<[ScriptedBot, ScriptedBot]> {
  const desk = await bots.bot(here, `${name} Desk`), press = await bots.bot(there, `${name} Press`, level);
  const lists = async (server: LinkedServer, bot: ScriptedBot) => (await bots.api(server, "GET", "bots?messages=0")).body.bots.some((one: { id: string; deviceOffline?: boolean }) => one.id === bot.id && one.deviceOffline === false);
  await soon(async () => await lists(here, press) && await lists(there, desk)).toEqual(true);
  return [desk, press];
}

const attach = (path: string) => ({ tool: "attach_file", arguments: { path } });
function deleteAttachment(server: LinkedServer, content: string): void {
  const stored = join(server.dataDir, "attachments");
  rmSync(join(stored, readdirSync(stored).find((name) => readFileSync(join(stored, name), "utf8") === content)!));
}

beforeAll(async () => {
  bots = await launchScriptedBots(["desktop-d", "server-a"], { wires: true });
  [here, there] = bots.servers as [LinkedServer, LinkedServer];
}, 120_000);

afterAll(async () => { await bots?.close(); }, 60_000);

it.concurrent("runs a job on the other bot's device, takes a change while it works, and brings one answer back", async () => {
  const [desk, press] = await pair("Far");
  bots.script(desk,
    { key: "far-go", match: ["FAR-GO"], steps: [ask(press, "Atlas", "FAR-ATLAS: print the atlas")], reply: "Asked." },
    { key: "far-read", ...ended });
  bots.script(press, { key: "far-atlas", match: ["FAR-ATLAS"], readyFile: bots.gate("atlas-runs"), gateFile: bots.gate("atlas"), echoSteered: true, reply: "Atlas printed" });
  await bots.say(desk, "FAR-GO");
  await bots.reached("atlas-runs");
  await soon(() => states(desk)).toEqual({ Atlas: "working" });
  const atlas = await jobId(desk, "Atlas");
  bots.script(desk, { key: "far-change", match: ["FAR-MORE"], steps: [{ arguments: { job: atlas, message: "FAR-CHANGE: with an index" } }], reply: "Told them." });
  await bots.say(desk, "FAR-MORE");
  const [half] = await bots.half(press, desk);
  await soon(async () => (await bots.messages(there, half!.threadId)).some((row) => row.jobPart?.part === "change")).toEqual(true);
  bots.open("atlas");

  await soon(() => bots.answers(desk)).toEqual([expect.stringMatching(/^Atlas printed.*FAR-CHANGE: with an index/s)]);
  await soon(() => states(desk)).toEqual({ Atlas: "replied" });
  expect(await bots.jobLines(press)).toMatchObject([{ id: atlas, side: "received", title: "Atlas", state: "replied", peer: { botId: desk.id, name: "Far Desk" } }]);
  expect((await bots.messages(there, half!.threadId)).filter((row) => row.jobPart && !row.forModel).map((row) => row.jobPart)).toEqual(["request", "change", "answer"].map((part) => ({ id: atlas, part })));
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("sends files along with a request and a change, and brings back those the work made", async () => {
  const [desk, press] = await pair("Cargo");
  const notes = bots.file(desk, "notes.txt", "Mountains, then rivers."), size = bots.file(desk, "size.txt", "A3"), poster = bots.file(press, "poster.txt", "A poster of mountains.");
  bots.script(desk,
    { key: "cargo-go", match: ["CARGO-GO"], steps: [{ arguments: { bot_ids: [press.id], title: "Poster", message: "CARGO-POSTER: print the notes", files: [notes] } }], reply: "Asked." },
    { key: "cargo-read", ...ended });
  bots.script(press,
    { key: "cargo-poster", match: ["CARGO-POSTER"], steps: [{ tool: "start_thread", arguments: { title: "Poster parts", message: "CARGO-PART: draw it" } }], reply: "I've started a subagent." },
    { key: "cargo-part", match: ["CARGO-PART"], steps: [{ tool: "attach_file", arguments: { path: poster } }], readyFile: bots.gate("cargo-part-runs"), gateFile: bots.gate("cargo-part"), reply: "Drawn." },
    { key: "cargo-changed", match: ["CARGO-SIZE"], reply: "Noted, the subagent is on it." },
    { key: "cargo-done", match: ["#Poster parts finished"], reply: "The poster is attached." });
  await bots.say(desk, "CARGO-GO");
  await bots.reached("cargo-part-runs");
  expect(Object.values(bots.copies(bots.prompt("cargo-poster")))).toEqual(["Mountains, then rivers."]);
  const id = await jobId(desk, "Poster");
  bots.script(desk, { key: "cargo-change", match: ["CARGO-MORE"], steps: [{ arguments: { job: id, message: "CARGO-SIZE: in this size", files: [size] } }], reply: "Told them." });
  await bots.say(desk, "CARGO-MORE");
  await soon(() => bots.ran("cargo-changed")).toEqual(1);
  expect(Object.values(bots.copies(bots.prompt("cargo-changed")))).toEqual(["A3"]);
  bots.open("cargo-part");

  await soon(() => bots.answers(desk).length).toEqual(1);
  const [answer] = bots.answers(desk) as [string];
  expect(answer).toMatch(/^The poster is attached\./);
  expect(bots.copies(answer)).toEqual({ [join(here.dataDir, "workspaces", desk.id, "from-bots", "Poster", "poster.txt")]: "A poster of mountains." });
  const [half] = await bots.half(press, desk);
  const rows = (await bots.messages(there, half!.threadId)).filter((row) => row.jobPart && !row.forModel);
  expect(rows.map((row) => [row.jobPart!.part, /name="([^"]+)"/.exec(row.text ?? "")?.[1] ?? row.attachments?.map((file) => "name" in file && file.name)]))
    .toEqual([["request", "notes.txt"], ["change", "size.txt"], ["answer", ["poster.txt"]]]);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("takes changes, words in the working bot's own chat and a stop while subagents of two jobs work, and answers once with the file", async () => {
  const [desk, press] = await pair("Tale");
  const page = bots.file(press, "meeting.md", "# The meeting");
  bots.script(desk,
    { key: "tale-go", match: ["TALE-GO"], steps: [ask(press, "Summary", "TALE-SUMMARY: make a page of the meeting"), ask(press, "Poster", "TALE-POSTER: print a poster")], reply: "Asked." },
    { key: "tale-read", ...ended });
  bots.script(press,
    { key: "tale-summary", match: ["TALE-SUMMARY"], steps: [{ tool: "start_thread", arguments: { title: "Summary page", message: "TALE-PAGE: make it" } }], reply: "I've started a subagent." },
    { key: "tale-page", match: ["TALE-PAGE"], steps: [{ tool: "attach_file", arguments: { path: page } }], readyFile: bots.gate("page-runs"), gateFile: bots.gate("page"), echoSteered: true, reply: "Page made" },
    { key: "tale-poster", match: ["TALE-POSTER"], steps: [{ tool: "start_thread", arguments: { title: "Poster art", message: "TALE-ART: draw it" } }], reply: "I've started a subagent." },
    { key: "tale-art", match: ["TALE-ART"], readyFile: bots.gate("art-runs"), gateFile: bots.gate("art"), reply: "Drawn." },
    { key: "tale-lunch", match: ["TALE-LUNCH"], reply: "Soup." },
    { key: "tale-done", match: ["#Summary page finished"], reply: "The page is attached." });
  await bots.say(desk, "TALE-GO");
  await Promise.all([bots.reached("page-runs"), bots.reached("art-runs")]);
  const subagent = (await bots.tasks(press)).find((task) => task.title === "Summary page")!.threadId, summary = await jobId(desk, "Summary");
  for (const change of ["TALE-LONGER", "TALE-PICTURES"]) {
    bots.script(press, { key: change, match: [change], steps: [{ tool: "message_thread", arguments: { thread_id: subagent, message: `Also: ${change}` } }], reply: "I've passed it on." });
    bots.script(desk, { key: `${change}-sent`, match: [`SAY-${change}`], steps: [{ arguments: { job: summary, message: change } }], reply: "Told them." });
    await bots.say(desk, `SAY-${change}`);
    await soon(() => bots.ran(change)).toEqual(1);
  }
  await bots.say(press, "TALE-LUNCH");
  await soon(async () => (await bots.messages(there, press.threadId)).some((row) => row.role === "bot" && row.text === "Soup.")).toEqual(true);
  expect((await bots.api(here, "POST", `bots/${desk.id}/bot-jobs/${await jobId(desk, "Poster")}/stop`)).body).toEqual({ stopped: true });
  await soon(() => states(desk)).toEqual({ Summary: "working", Poster: "stopped" });
  bots.open("page");

  await soon(() => states(desk)).toEqual({ Summary: "replied", Poster: "stopped" });
  await soon(() => bots.answers(desk).length).toEqual(1);
  expect(bots.answers(desk)[0]).toMatch(/^The page is attached\./);
  expect(Object.values(bots.copies(bots.answers(desk)[0]!))).toEqual(["# The meeting"]);
  expect(bots.prompt("tale-done")).toMatch(/Page made.*TALE-LONGER.*TALE-PICTURES/s);
  expect([(await bots.half(press, desk)).length, bots.ran("tale-read"), bots.ran("tale-page")]).toEqual([1, 1, 1]);
  expect(await bots.jobLines(press)).toHaveLength(2);
  expect((await bots.api(there, "GET", "tracked-tasks")).body.tasks.filter((task: { botId: string }) => task.botId === press.id)).toEqual([]);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("brings back the files of two subagents, one of them on another device, also when both made one of the same name, another is gone and the last reply repeats an earlier one, and only the asking bot tells the person", async () => {
  const desk = await bots.bot(here, "Twin Desk"), press = await bots.bot(here, "Twin Press");
  const drafts = [press, { ...press, server: there }].map((bot) => bots.file(bot, "draft.txt", `Drawn on ${bot.server.host}.`)), sketch = bots.file({ ...press, server: there }, "sketch.txt", "A first sketch.");
  const events = await Promise.all([here, there].map((server) => openSse(`${server.url}/api/events`)));
  bots.script(desk, { key: "twin-go", match: ["TWIN-GO"], steps: [ask(press, "Map", "TWIN-MAP: draw it twice")], reply: "Asked." }, { key: "twin-read", ...ended, reply: "Two maps are here." });
  bots.script(press,
    { key: "twin-map", match: ["TWIN-MAP"], steps: [start("North", "TWIN-NORTH: draw it"), start("South", "TWIN-SOUTH: draw it", there.host)], reply: "Both are attached." },
    { key: "twin-north", match: ["TWIN-NORTH"], steps: [attach(drafts[0]!)], reply: "North is drawn." },
    { key: "twin-south", match: ["TWIN-SOUTH"], steps: [attach(sketch), attach(drafts[1]!)], readyFile: bots.gate("south-drawn"), gateFile: bots.gate("south"), reply: "South is drawn." },
    { key: "twin-done", match: [" finished"], repeat: true, reply: "Both are attached." });
  await bots.say(desk, "TWIN-GO");
  await bots.reached("south-drawn");
  deleteAttachment(there, "A first sketch.");
  bots.open("south");

  await soon(() => bots.answers(desk).length).toEqual(1);
  expect(Object.values(bots.copies(bots.answers(desk)[0]!)).sort()).toEqual(["Drawn on desktop-d.", "Drawn on server-a."]);
  expect(bots.answers(desk)[0]).toMatch(/^Both are attached\..*no longer exist[^\n]*\n- sketch\.txt/s);
  const [half] = await bots.half(press, desk);
  expect((await bots.messages(here, half!.threadId)).find((row) => row.jobPart?.part === "answer" && !row.forModel)!.attachments).toHaveLength(2);
  const noticesOf = ({ id }: ScriptedBot) => events.flatMap(({ frames }) => frames).filter((frame) => frame.kind === "notify" && frame.notification.botId === id).map((frame) => frame.notification.body);
  await soon(() => noticesOf(desk).includes("Two maps are here.")).toEqual(true);
  expect(noticesOf(press)).toEqual([]);
  events.forEach((one) => one.close());
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("lets work a webhook started message and stop only the threads it opened itself, here and on another device", async () => {
  const desk = await bots.bot(here, "Gate Desk"), opened = (id: string) => ({ capture: { [id]: "\\[thread id: ([\\w-]+)\\]" } });
  bots.script(desk,
    { key: "gate-own", match: ["GATE-OWN"], steps: [start("Diary", "GATE-DIARY: keep it"), start("Far diary", "GATE-FAR: keep it", there.host)], reply: "Started." },
    ...["GATE-DIARY", "GATE-FAR", "GATE-ORDER", "GATE-AWAY"].map((key) => ({ key, match: [key], reply: "Kept." })),
    { key: "gate-more", match: ["GATE-MORE"], repeat: true, reply: "Kept more." },
    { key: "gate-results", match: [" finished"], repeat: true, reply: "Noted." });
  await bots.say(desk, "GATE-OWN");
  await soon(() => [bots.ran("GATE-DIARY"), bots.ran("GATE-FAR")]).toEqual([1, 1]);
  await bots.settled(desk);
  const farDiary = () => (JSON.parse(readFileSync(join(here.dataDir, "remote-threads.json"), "utf8")) as { started: Array<{ threadId: string; title: string; stopOwed?: unknown }> }).started.find((one) => one.title === "Far diary")!;
  const diaries = [(await bots.tasks(desk)).find((task) => task.title === "Diary")!.threadId, farDiary().threadId];
  const tell = (id: string) => ({ tool: "message_thread", arguments: { thread_id: id, message: "GATE-MORE: write this" } });
  bots.script(desk, { key: "gate-hook", match: ["GATE-HOOK"], steps: [
    ...diaries.flatMap((id) => [{ ...tell(id), expectError: true }, { tool: "stop_thread", arguments: { thread_id: id }, expectError: true }]),
    { ...start("Order", "GATE-ORDER: note it"), ...opened("near") }, { ...start("Far order", "GATE-AWAY: note it", there.host), ...opened("far") },
    tell("{{near}}"), tell("{{far}}"),
  ], reply: "Passed on." });
  await bots.fireWebhook(desk, "GATE-HOOK: pass it on");

  await soon(() => bots.ran("gate-hook")).toEqual(1);
  expect(bots.told("gate-hook")).toEqual([...Array(4).fill(expect.stringContaining(OUTSIDE_STAYS_HERE)), ...["#Order", "#Far order", "#Order", "#Far order"].map((thread) => expect.stringContaining(thread))]);
  expect(farDiary().stopOwed, "a stop that is sent again later").toBeUndefined();
  expect(bots.unplanned(desk)).toEqual([]);
}, 120_000);

const setLevel = async (bot: ScriptedBot, approvalMode: "ask" | "full") =>
  expect((await bots.api(bot.server, "PATCH", `bots/${bot.id}`, { approvalMode, applyToAllThreads: true })).status).toBe(200);
const allowThreadThere = async (bot: ScriptedBot) => {
  const asked = async () => (await bots.messages(bot.server, bot.threadId)).find(({ card }) => card?.tool === DEVICE_THREAD_CARD && !card.answered)?.card?.requestId;
  await soon(async () => await asked() !== undefined).toEqual(true);
  expect((await bots.api(bot.server, "POST", `threads/${bot.threadId}/respond`, { requestId: await asked(), behavior: "allow" })).status).toBe(200);
};

const tookInResult = async (bot: ScriptedBot, title: string) => {
  await soon(async () => (await bots.messages(bot.server, bot.threadId)).some((row) => row.text?.startsWith(`#${title} on `) && row.text.includes(" finished"))).toEqual(true);
  await bots.settled(bot);
};

it.concurrent("keeps a bot's full access two devices away, there and back here, also where an earlier thread of its own had to ask", async () => {
  const desk = await bots.bot(here, "Trip Desk", "ask");
  bots.script(desk,
    { key: "trip-first", match: ["TRIP-FIRST"], steps: [start("Low", "TRIP-LOW: go", there.host)], reply: "Started." },
    { key: "trip-low", match: ["TRIP-LOW"], reply: "Low." },
    { key: "trip-go", match: ["TRIP-GO"], steps: [start("Out", "TRIP-OUT: go", there.host)], reply: "Started." },
    { key: "trip-out", match: ["TRIP-OUT"], steps: [start("On", "TRIP-ON: go on"), start("Back", "TRIP-BACK: come back", here.host)], reply: "Going on." },
    { key: "trip-on", match: ["TRIP-ON"], reply: "On." }, { key: "trip-back", match: ["TRIP-BACK"], reply: "Back." },
    { key: "trip-results", match: [" finished"], repeat: true, reply: "Noted." });
  await bots.say(desk, "TRIP-FIRST");
  await allowThreadThere(desk);
  await soon(() => bots.levels("trip-low")).toEqual(["default"]);
  await tookInResult(desk, "Low");
  await setLevel(desk, "full");
  await bots.say(desk, "TRIP-GO");

  await soon(() => bots.levels("trip-out", "trip-on", "trip-back")).toEqual(["bypassPermissions", "bypassPermissions", "bypassPermissions"]);
  expect(bots.unplanned(desk)).toEqual([]);
}, 120_000);

it.concurrent("holds a thread there to its own level when the person lowers the bot's, and what it opens back here to the new one, and shows a thread it opened there on both devices, with its question answered from here", async () => {
  const desk = await bots.bot(here, "Lower Desk", "full");
  bots.script(desk,
    { key: "lower-go", match: ["LOWER-GO"], steps: [start("Out", "LOWER-OUT: go", there.host)], reply: "Started." },
    { key: "lower-out", match: ["LOWER-OUT"], steps: [start("Wait", "LOWER-WAIT: hold on")], reply: "Waiting." },
    { key: "lower-wait", match: ["LOWER-WAIT"], readyFile: bots.gate("lower-runs"), gateFile: bots.gate("lower"), reply: "Held." },
    { key: "lower-next", match: ["LOWER-NEXT"], steps: [start("Low", "LOWER-LOW: go", there.host)], reply: "Started." },
    { key: "lower-low", match: ["LOWER-LOW"], steps: [start("Low kid", "LOWER-KID: go")], reply: "Low." }, { key: "lower-kid", match: ["LOWER-KID"], steps: [start("Home", "LOWER-HOME: go", here.host)], reply: "Kid." }, { key: "lower-home", match: ["LOWER-HOME"], reply: "Home." },
    { key: "lower-more", match: ["#Wait finished"], steps: [start("On", "LOWER-ON: go on"), start("Back", "LOWER-BACK: come back", here.host)], reply: "Going on." },
    { key: "lower-on", match: ["LOWER-ON"], reply: "On." }, { key: "lower-back", match: ["LOWER-BACK"], reply: "Back." },
    { key: "lower-results", match: [" finished"], repeat: true, reply: "Noted." });
  await bots.say(desk, "LOWER-GO");
  await bots.reached("lower-runs");
  await setLevel(desk, "ask");
  await bots.say(desk, "LOWER-NEXT");
  await allowThreadThere(desk);
  const listed = async (server: LinkedServer, title: string) => (await bots.tasks({ ...desk, server })).find((task) => task.title === title);
  await soon(async () => (await listed(here, "Low kid"))?.activity).toEqual("waiting-on-you");
  const low = (await listed(here, "Low"))!.threadId, kid = (await listed(here, "Low kid"))!;
  expect([kid, await listed(there, "Low kid")]).toEqual(Array(2).fill(expect.objectContaining({ threadId: kid.threadId, activity: "waiting-on-you", openedBy: expect.objectContaining({ threadId: low }) })));
  await allowThreadThere({ ...desk, threadId: kid.threadId });
  await soon(() => bots.levels("lower-low", "lower-kid", "lower-home")).toEqual(["default", "default", "default"]);
  bots.open("lower");

  await soon(() => bots.levels("lower-out", "lower-on", "lower-back")).toEqual(["bypassPermissions", "bypassPermissions", "default"]);
  expect(bots.unplanned(desk)).toEqual([]);
}, 120_000);

it.concurrent("keeps a job at the level it was given, also in what its threads open on another device and back here", async () => {
  const desk = await bots.bot(here, "Cap Desk", "ask"), press = await bots.bot(here, "Cap Press", "full");
  bots.script(desk, { key: "cap-go", match: ["CAP-GO"], steps: [ask(press, "Chart", "CAP-CHART: draw it")], reply: "Asked." }, { key: "cap-read", ...ended });
  bots.script(press,
    { key: "cap-first", match: ["CAP-FIRST"], steps: [start("Old", "CAP-OLD: go", there.host)], reply: "Started." }, { key: "cap-old", match: ["CAP-OLD"], reply: "Old." },
    { key: "cap-chart", match: ["CAP-CHART"], steps: [start("Far", "CAP-FAR: go", there.host)], reply: "Started." },
    { key: "cap-far", match: ["CAP-FAR"], steps: [start("Far kid", "CAP-NEAR: go"), start("Back", "CAP-BACK: go", here.host)], reply: "Far." }, { key: "cap-farkid", match: ["CAP-NEAR"], reply: "Far kid." },
    { key: "cap-back", match: ["CAP-BACK"], steps: [start("Back kid", "CAP-LAST: go")], reply: "Back." }, { key: "cap-backkid", match: ["CAP-LAST"], reply: "Back kid." },
    { key: "cap-results", match: [" finished"], repeat: true, reply: "Noted." });
  await bots.say(press, "CAP-FIRST");
  await soon(() => bots.levels("cap-old")).toEqual(["bypassPermissions"]);
  await bots.say(desk, "CAP-GO");
  await soon(async () => (await bots.half(press, desk)).length).toEqual(1);
  await allowThreadThere({ ...press, threadId: (await bots.half(press, desk))[0]!.threadId });
  const far = async () => (await bots.tasks({ ...press, server: there })).find((task) => task.title === "Far")?.threadId;
  await soon(async () => await far() !== undefined).toEqual(true);
  await allowThreadThere({ ...press, server: there, threadId: (await far())! });

  await soon(() => bots.levels("cap-chart", "cap-far", "cap-farkid", "cap-back", "cap-backkid")).toEqual(Array(5).fill("default"));
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("keeps a job from each side apart when both bots ask each other at once", async () => {
  const [desk, press] = await pair("Both");
  bots.script(desk,
    { key: "both-desk", match: ["BOTH-GO"], steps: [ask(press, "Paper", "BOTH-PAPER: which paper is left?")], reply: "Asked." },
    { key: "both-ink", match: ["BOTH-INK"], gateFile: bots.gate("both"), reply: "Blue ink." },
    { key: "both-desk-read", ...ended });
  bots.script(press,
    { key: "both-press", match: ["BOTH-GO"], steps: [ask(desk, "Ink", "BOTH-INK: which ink is left?")], reply: "Asked." },
    { key: "both-paper", match: ["BOTH-PAPER"], gateFile: bots.gate("both"), reply: "Matte paper." },
    { key: "both-press-read", ...ended });
  await Promise.all([bots.say(desk, "BOTH-GO"), bots.say(press, "BOTH-GO")]);
  await soon(() => states(desk)).toEqual({ Paper: "working", Ink: "working" });
  bots.open("both");

  await soon(() => [bots.answers(desk), bots.answers(press)]).toEqual([["Matte paper."], ["Blue ink."]]);
  await soon(async () => [await states(desk), await states(press)]).toEqual([{ Paper: "replied", Ink: "replied" }, { Paper: "replied", Ink: "replied" }]);
  expect([await bots.half(desk, press), await bots.half(press, desk)].map((halves) => halves.length)).toEqual([1, 1]);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("takes the asking bot's words, or the person's on the other device, as the answer to a question there", async () => {
  const [desk, press] = await pair("Query", "ask"), project = bots.gate("query-project");
  mkdirSync(project);
  expect((await bots.api(here, "PATCH", `bots/${desk.id}`, { cwd: project })).status).toBe(200);
  bots.script(desk,
    { key: "query-go", match: ["QUERY-GO"], steps: [ask(press, "Poster", "QUERY-POSTER: print it"), ask(press, "Card", "QUERY-CARD: print it")], reply: "Asked." },
    { key: "query-waits", match: ["waiting on"], repeat: true, reply: "It waits on you." },
    { key: "query-read", ...ended });
  bots.script(press,
    { key: "query-poster", match: ["QUERY-POSTER"], reply: "NEEDS INPUT: How long?" },
    { key: "query-card", match: ["QUERY-CARD"], reply: "NEEDS INPUT: Which paper?" },
    { key: "query-long", match: ["QUERY-TWO"], reply: "Poster: two metres." },
    { key: "query-paper", match: ["Thick paper"], reply: "Card: thick paper." });
  await bots.say(desk, "QUERY-GO");
  await soon(() => states(desk)).toEqual({ Poster: "needs-answer", Card: "needs-answer" });
  const lines = await bots.jobLines(desk), [half] = await bots.half(press, desk);
  const cards = (await bots.messages(there, half!.threadId)).filter((row) => row.card);
  expect(Object.fromEntries(cards.map((row) => [row.card!.subtitle, row.id]))).toEqual({ "How long?": lines.find((line) => line.title === "Poster")!.at!.messageId, "Which paper?": lines.find((line) => line.title === "Card")!.at!.messageId });
  const { requestId } = cards.find((row) => row.card!.subtitle === "Which paper?")!.card!;
  expect((await bots.api(there, "POST", `threads/${half!.threadId}/respond`, { requestId, behavior: "answer", message: "Thick paper" })).status).toBe(200);
  await soon(async () => [bots.answers(desk), (await bots.tasks(desk)).some((task) => task.busy)]).toEqual([["Card: thick paper."], false]);
  bots.script(desk, { key: "query-tell", match: ["QUERY-TELL"], steps: [{ arguments: { job: await jobId(desk, "Poster"), message: "QUERY-TWO: two metres" } }], reply: "Told them." });
  await bots.say(desk, "QUERY-TELL");

  await soon(() => bots.answers(desk).sort()).toEqual(["Card: thick paper.", "Poster: two metres."]);
  expect(await states(desk)).toEqual({ Poster: "replied", Card: "replied" });
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("keeps both bots on their devices while a job between them is open", async () => {
  const [desk, press] = await pair("Stay");
  bots.script(desk, { key: "stay-go", match: ["STAY-GO"], steps: [ask(press, "Banner", "STAY-BANNER: which size?")], reply: "Asked." }, { key: "stay-question", match: ["is blocked on a question"], reply: "They'll say." });
  bots.script(press, { key: "stay-banner", match: ["STAY-BANNER"], reply: "NEEDS INPUT: Which size?" });
  await bots.say(desk, "STAY-GO");
  await soon(() => bots.ran("stay-question")).toEqual(1);
  const move = (bot: ScriptedBot, to: LinkedServer) => bots.api(bot.server, "POST", `device-moves/${bot.id}`, { deviceId: to.id });
  expect(await Promise.all([move(desk, there), move(press, here)])).toEqual([
    { status: 409, body: { error: 'Stay Desk has an open job with Stay Press, "Banner". It can move once that is done or stopped.' } },
    { status: 409, body: { error: 'Stay Press has an open job with Stay Desk, "Banner". It can move once that is done or stopped.' } }]);
}, 120_000);

it.concurrent("stops a job on the other device with its subagent, and doesn't start the bot that asked", async () => {
  const [desk, press] = await pair("Halt");
  bots.script(desk, { key: "halt-go", match: ["HALT-GO"], steps: [ask(press, "Globe", "HALT-GLOBE: build the globe")], reply: "Asked." }, { key: "halt-read", ...ended });
  bots.script(press,
    { key: "halt-globe", match: ["HALT-GLOBE"], steps: [{ tool: "start_thread", arguments: { title: "Globe parts", message: "HALT-PART: cut them" } }], reply: "I've started a subagent." },
    { key: "halt-part", match: ["HALT-PART"], readyFile: bots.gate("globe-part"), gateFile: bots.gate("never"), reply: "Never said." });
  await bots.say(desk, "HALT-GO");
  await bots.reached("globe-part");
  await soon(async () => (await bots.half(press, desk))[0]!.busy ?? false).toEqual(false);
  expect((await bots.api(here, "POST", `bots/${desk.id}/bot-jobs/${await jobId(desk, "Globe")}/stop`)).status).toBe(200);

  await soon(async () => (await bots.jobLines(press)).map((line) => [line.state, line.stoppedBy])).toEqual([["stopped", { kind: "person" }]]);
  expect(await states(desk)).toEqual({ Globe: "stopped" });
  await soon(async () => (await bots.tasks(press)).find((task) => task.title === "Globe parts")?.busy ?? false).toEqual(false);
  await bots.settled(desk);
  expect(bots.ran("halt-read")).toBe(0);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it.concurrent("ends a job the person stops in the working bot's own chat on the other device, and doesn't start the bot that asked", async () => {
  const [desk, press] = await pair("Quit");
  bots.script(desk, { key: "quit-go", match: ["QUIT-GO"], steps: [ask(press, "Sail", "QUIT-SAIL: sew it")], reply: "Asked." });
  bots.script(press, { key: "quit-sail", match: ["QUIT-SAIL"], readyFile: bots.gate("sail-runs"), gateFile: bots.gate("no-sail"), reply: "Never said." });
  await bots.say(desk, "QUIT-GO");
  await bots.reached("sail-runs");
  const [half] = await bots.half(press, desk);
  expect((await bots.api(there, "POST", `bots/${press.id}/interrupt`, { threadId: half!.threadId })).status).toBe(200);

  await soon(async () => (await bots.jobLines(desk)).map((line) => [line.state, line.stoppedBy])).toEqual([["stopped", { kind: "person" }]]);
  await bots.settled(desk);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it("gives a job, and what is added to it, once each when the other device's replies get lost", async () => {
  const [desk, press] = await pair("Echo"), wire = bots.wires[1]!, names = bots.file(desk, "names.txt", "Ann and Bo");
  const sentTwiceWithoutReply = async (route: string, send: () => Promise<void>) => {
    const sent = () => wire.passed.filter((one) => one.route === route).length, before = sent();
    const hear = wire.replaceAnswer((one) => one.route === route, { status: 504, error: "Too slow." });
    await send();
    await soon(() => sent() >= before + 2).toEqual(true);
    hear();
  };
  bots.script(desk, { key: "echo-go", match: ["ECHO-GO"], steps: [{ arguments: { bot_ids: [press.id], title: "Cards", message: "ECHO-CARDS: print them", files: [names] } }], reply: "Asked." }, { key: "echo-read", ...ended });
  bots.script(press, { key: "echo-cards", match: ["ECHO-CARDS"], readyFile: bots.gate("cards-run"), gateFile: bots.gate("cards"), echoSteered: true, reply: "Cards printed" });
  await sentTwiceWithoutReply("bot-job-open", () => bots.say(desk, "ECHO-GO"));
  await soon(() => states(desk)).toEqual({ Cards: "working" });
  await bots.reached("cards-run");
  const cards = await jobId(desk, "Cards");
  bots.script(desk, { key: "echo-change", match: ["ECHO-MORE"], steps: [{ arguments: { job: cards, message: "ECHO-GOLD: in gold" } }], reply: "Told them." });
  await sentTwiceWithoutReply("bot-job-change", () => bots.say(desk, "ECHO-MORE"));
  bots.open("cards");

  await soon(() => bots.answers(desk)).toEqual([expect.stringMatching(/^Cards printed.*ECHO-GOLD: in gold/s)]);
  const [half] = await bots.half(press, desk);
  expect((await bots.messages(there, half!.threadId)).filter((row) => row.jobPart && !row.forModel).map((row) => row.jobPart!.part)).toEqual(["request", "change", "answer"]);
  expect([bots.ran("echo-cards"), (await bots.jobLines(press)).length]).toEqual([1, 1]);
  expect(readdirSync(join(there.dataDir, "workspaces", press.id, "from-bots"))).toEqual(["Cards"]);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it("ends a job the same way on both devices when a stop crosses the answer, also when one of its files is gone, and doesn't start the bot that asked", async () => {
  const [desk, press] = await pair("Cross"), stamp = bots.file(press, "stamp.txt", "A round stamp."), proof = bots.file(press, "proof.txt", "A first print.");
  bots.script(desk, { key: "cross-go", match: ["CROSS-GO"], steps: [ask(press, "Stamp", "CROSS-STAMP: cut it")], reply: "Asked." }, { key: "cross-read", ...ended });
  bots.script(press, { key: "cross-stamp", match: ["CROSS-STAMP"], steps: [attach(proof), attach(stamp)], readyFile: bots.gate("stamp-runs"), gateFile: bots.gate("stamp"), reply: "The stamp is cut." });
  await bots.say(desk, "CROSS-GO");
  await bots.reached("stamp-runs");
  deleteAttachment(there, "A first print.");
  await soon(() => states(desk)).toEqual({ Stamp: "working" });
  const hear = bots.wires[1]!.replaceAnswer((one) => one.route === "bot-job-state", { status: 504, error: "Too slow." });
  bots.open("stamp");
  await soon(() => states(press)).toEqual({ Stamp: "replied" });
  expect((await bots.api(here, "POST", `bots/${desk.id}/bot-jobs/${await jobId(desk, "Stamp")}/stop`)).body).toEqual({ stopped: true });

  await soon(() => states(desk)).toEqual({ Stamp: "replied" });
  hear();
  expect(await states(press)).toEqual({ Stamp: "replied" });
  expect((await bots.messages(here, desk.threadId)).findLast((row) => row.jobPart?.part === "answer")!.text).toMatch(/The stamp is cut\..*no longer exist.*- proof\.txt/s);
  expect(readFileSync(join(here.dataDir, "workspaces", desk.id, "from-bots", "Stamp", "stamp.txt"), "utf8")).toBe("A round stamp.");
  await bots.settled(desk);
  expect(bots.ran("cross-read")).toBe(0);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it("stops a stopped job's subagent on another device once that device can be told, also after a restart here", async () => {
  const desk = await bots.bot(here, "Owed Desk"), press = await bots.bot(here, "Owed Press");
  bots.script(desk, { key: "owed-go", match: ["OWED-GO"], steps: [ask(press, "Kite", "OWED-KITE: build it")], reply: "Asked." });
  bots.script(press,
    { key: "owed-kite", match: ["OWED-KITE"], steps: [start("Kite tail", "OWED-TAIL: sew it", there.host)], reply: "I've started a subagent." },
    { key: "owed-tail", match: ["OWED-TAIL"], readyFile: bots.gate("tail-runs"), gateFile: bots.gate("no-tail"), reply: "Never said." });
  await bots.say(desk, "OWED-GO");
  await bots.reached("tail-runs");
  const sewing = async () => (await bots.tasks({ ...press, server: there })).some((task) => task.busy);
  const tell = bots.wires[1]!.answerInstead((one) => one.route === "worker-thread", { status: 504, error: "Too slow." });
  expect((await bots.api(here, "POST", `bots/${desk.id}/bot-jobs/${await jobId(desk, "Kite")}/stop`)).body).toEqual({ stopped: true });
  await soon(() => bots.wires[1]!.passed.some((one) => one.route === "worker-thread")).toEqual(true);
  await here.stopKeepingTailscaleOnline();
  await here.start();
  expect(await sewing()).toBe(true);
  tell();

  await soon(sewing).toEqual(false);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it("waits for a device that is off, and gets the answer once it is back, also after a restart in the middle", async () => {
  const [desk, press] = await pair("Off");
  bots.script(desk, { key: "off-go", match: ["OFF-GO"], steps: [ask(press, "Chart", "OFF-CHART: draw the chart")], reply: "Asked." }, { key: "off-read", ...ended });
  bots.script(press,
    { key: "off-chart", match: ["OFF-CHART"], steps: [{ tool: "start_thread", arguments: { title: "Chart lines", message: "OFF-PART: draw them" } }], reply: "I've started a subagent." },
    { key: "off-part", match: ["OFF-PART"], readyFile: bots.gate("chart-part"), gateFile: bots.gate("chart"), reply: "Six lines." },
    { key: "off-part-again", match: ["Tako restarted while", "OFF-PART"], reply: "Six lines." },
    { key: "off-answer", match: ["#Chart lines finished"], reply: "Your chart has six lines." });
  await there.stop();
  await bots.say(desk, "OFF-GO");
  await soon(() => states(desk)).toEqual({ Chart: "offline" });
  await there.start();
  await bots.reached("chart-part");
  await there.stop();
  bots.open("chart");
  await there.start();

  await soon(() => bots.answers(desk)).toEqual(["Your chart has six lines."]);
  await soon(async () => [await states(desk), await states(press)]).toEqual([{ Chart: "replied" }, { Chart: "replied" }]);
  expect(bots.ran("off-chart")).toBe(1);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 180_000);

it("starts a bot's thread there, and what that thread opens itself, once the bot's own device answers, tells both openers so, and passes on a refusal", async () => {
  const desk = await bots.bot(here, "Slow Desk", "full");
  bots.script(desk,
    { key: "slow-go", match: ["SLOW-GO"], steps: [start("Survey", "SLOW-SURVEY: go", there.host)], reply: "Started." },
    { key: "slow-survey", match: ["SLOW-SURVEY"], steps: [start("Count", "SLOW-COUNT: count them")], reply: "Counting." },
    { key: "slow-count", match: ["SLOW-COUNT"], reply: "Forty." },
    { key: "slow-answer", match: ["#Count finished", "Forty."], reply: "There are forty." }, { key: "slow-told", match: ["There are forty."], reply: "Noted." },
    { key: "slow-last", match: ["SLOW-LAST"], steps: [start("Extra", "SLOW-EXTRA: go", there.host)], reply: "Started." }, { key: "slow-refused", match: ["#Extra", " failed", "That bot is no longer on its device"], reply: "Noted." });
  let answered = 0;
  const readable = bots.wires[0]!.answerInstead(({ route }) => route === "remote-persona-read" && answered-- <= 0, { status: 503, error: "Out of reach." });
  await bots.say(desk, "SLOW-GO");
  await soon(() => bots.ran("slow-go")).toEqual(1);
  answered = 1;
  await soon(async () => (await bots.tasks({ ...desk, server: there })).find((task) => task.title === "Survey" && bots.ran("slow-survey"))?.busy).toEqual(false);
  readable();

  await soon(() => bots.ran("slow-told")).toEqual(1);
  for (const opener of ["slow-go", "slow-survey"]) expect(JSON.stringify(bots.turns().find((turn) => turn.planKey === opener)!.evidence)).toContain("starts by itself once it can.");

  const readableAgain = bots.wires[0]!.answerInstead(({ route }) => route === "remote-persona-read", { status: 404, error: "That bot is no longer on its device." });
  await bots.say(desk, "SLOW-LAST");
  await soon(async () => (await bots.messages(here, desk.threadId)).filter((row) => row.text?.startsWith("#Extra on") && row.text.includes("That bot is no longer on its device")).length).toEqual(1);
  readableAgain();
  expect(bots.unplanned(desk)).toEqual([]);
}, 120_000);

it("carries on after a restart there what a bot's thread there had opened itself, once the bot's own device can be reached, as the bot and without a tool the bot may not use", async () => {
  const desk = await bots.bot(here, "Nest Desk", "full");
  expect((await bots.api(here, "PATCH", `bots/${desk.id}`, { soul: "Sign as the gardener.", toolScope: { deny: ["mcp:agents:message_person"] } })).status).toBe(200);
  bots.script(desk,
    { key: "nest-go", match: ["NEST-GO"], steps: [start("Survey", "NEST-SURVEY: go", there.host)], reply: "Started." },
    { key: "nest-survey", match: ["NEST-SURVEY"], steps: [start("Count", "NEST-COUNT: count them")], reply: "Counting." },
    { key: "nest-count", match: ["NEST-COUNT"], readyFile: bots.gate("nest-runs"), gateFile: bots.gate("nest"), reply: "Forty." },
    { key: "nest-answer", match: ["#Count finished", "Forty."], reply: "There are forty." }, { key: "nest-told", match: ["There are forty."], reply: "Noted." });
  await bots.say(desk, "NEST-GO");
  await bots.reached("nest-runs");
  const reachable = bots.wires[0]!.answerInstead(() => true, { status: 503, error: "Out of reach." });
  await there.stopKeepingTailscaleOnline();
  await there.start();
  bots.open("nest");
  reachable();

  await soon(() => bots.ran("nest-told")).toEqual(1);
  const count = bots.turns(there).find((turn) => turn.planKey === "nest-count")!;
  expect(count.system).toContain("Sign as the gardener.");
  expect(JSON.stringify(count.evidence![0])).toContain('"start_thread"');
  expect(JSON.stringify(count.evidence![0])).not.toContain('"message_person"');
  expect(bots.unplanned(desk)).toEqual([]);
}, 120_000);

it("wakes a bot's thread there with its subagent's result once the bot's own device answers, also after a restart there or while it still counts as online, at the thread's own level, and passes on a refusal", async () => {
  const desk = await bots.bot(here, "Late Desk", "full");
  bots.script(desk,
    { key: "late-first", match: ["LATE-FIRST"], steps: [start("Map", "LATE-MAP: go", there.host)], reply: "Started." }, { key: "late-map", match: ["LATE-MAP"], reply: "Mapped." },
    { key: "late-go", match: ["LATE-GO"], steps: [start("Survey", "LATE-SURVEY: go", there.host)], reply: "Started." },
    { key: "late-survey", match: ["LATE-SURVEY"], steps: [start("Count", "LATE-COUNT: count them")], reply: "Counting." },
    { key: "late-count", match: ["LATE-COUNT"], readyFile: bots.gate("late-runs"), gateFile: bots.gate("late"), reply: "Forty." },
    { key: "late-answer", match: ["#Count finished", "Forty."], steps: [start("Check", "LATE-CHECK: count again")], reply: "Checking." },
    { key: "late-check", match: ["LATE-CHECK"], readyFile: bots.gate("late-checks"), gateFile: bots.gate("late-again"), reply: "Forty indeed." }, { key: "late-told", match: ["#Check finished"], reply: "There are forty." },
    { key: "late-read", match: ["There are forty."], reply: "Noted." }, { key: "late-results", match: [" finished"], repeat: true, reply: "Noted." });
  await bots.say(desk, "LATE-FIRST");
  await soon(() => bots.levels("late-map")).toEqual(["bypassPermissions"]);
  await tookInResult(desk, "Map");
  await setLevel(desk, "ask");
  await bots.say(desk, "LATE-GO");
  await allowThreadThere(desk);
  await bots.reached("late-runs");
  const survey = (await bots.tasks({ ...desk, server: there })).find((task) => task.title === "Survey")!.threadId;
  const queuedThere = async () => (await bots.api(there, "GET", "bots?messages=0")).body.botQueuedMessages[survey]?.length;
  const reachable = bots.wires[0]!.answerInstead(() => true, { status: 503, error: "Out of reach." });
  await soon(async () => (await bots.api(there, "GET", "devices")).body.devices.find((device: { id: string }) => device.id === here.id).online).toEqual(false);
  bots.open("late");
  await soon(queuedThere).toEqual(1);
  await there.stopKeepingTailscaleOnline();
  await there.start();
  expect(await queuedThere()).toBe(1);
  reachable();

  await bots.reached("late-checks");
  let unread = 0;
  const readable = bots.wires[0]!.answerInstead(({ route }) => route === "remote-persona-read" && unread++ === 0, { status: 503, error: "Out of reach." });
  bots.open("late-again");
  await soon(() => bots.ran("late-read")).toEqual(1);
  readable();
  expect(unread).toBeGreaterThan(1);
  const rows = await bots.messages(there, survey);
  expect(rows.filter((row) => row.role === "user" && row.text?.includes("Forty indeed."))).toHaveLength(1);
  expect(rows.filter((row) => row.tool?.name.startsWith("error"))).toEqual([]);

  const readableAgain = bots.wires[0]!.answerInstead(({ route }) => route === "remote-persona-read", { status: 404, error: "That bot is no longer on its device." });
  bots.script(desk, { key: "late-more", match: ["LATE-MORE"], steps: [{ tool: "message_thread", arguments: { thread_id: survey, message: "Count the lids too." } }], reply: "Passed on." },
    { key: "late-refused", match: ["#Survey on", "failed", "That bot is no longer on its device"], reply: "Noted." });
  await bots.say(desk, "LATE-MORE");
  await soon(() => bots.ran("late-refused")).toEqual(1);
  readableAgain();
  expect(bots.levels("late-survey", "late-answer", "late-check")).toEqual(["default", "default", "default"]);
  expect(bots.unplanned(desk)).toEqual([]);
}, 180_000);
