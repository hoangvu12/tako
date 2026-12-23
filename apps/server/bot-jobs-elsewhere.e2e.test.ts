import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { LinkedServer } from "./testing/linked-servers.ts";
import { launchScriptedBots, type ScriptedBot, type ScriptedBots, soon } from "./testing/scripted-bots.ts";

let bots: ScriptedBots;
let here: LinkedServer;
let there: LinkedServer;

const ask = (to: ScriptedBot, title: string, message: string) => ({ arguments: { bot_ids: [to.id], title, message } });
const ended = { match: ["Read it with assignment_status"], repeat: true, reply: "Read it." };
const states = async (bot: ScriptedBot) => Object.fromEntries((await bots.jobLines(bot)).map((line) => [line.title, line.state]));
const jobId = async (bot: ScriptedBot, title: string) => (await bots.jobLines(bot)).find((line) => line.title === title)!.id;

async function pair(name: string, level?: "ask"): Promise<[ScriptedBot, ScriptedBot]> {
  const desk = await bots.bot(here, `${name} Desk`), press = await bots.bot(there, `${name} Press`, level);
  const lists = async (server: LinkedServer, bot: ScriptedBot) => (await bots.api(server, "GET", "bots?messages=0")).body.bots.some((one: { id: string; deviceOffline?: boolean }) => one.id === bot.id && one.deviceOffline === false);
  await soon(async () => await lists(here, press) && await lists(there, desk)).toEqual(true);
  return [desk, press];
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
  expect((await bots.api(there, "GET", `bots/${press.id}/tracked-tasks`)).body.tasks).toEqual([]);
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

it("ends a job the same way on both devices when a stop crosses the answer, and doesn't start the bot that asked", async () => {
  const [desk, press] = await pair("Cross"), stamp = bots.file(press, "stamp.txt", "A round stamp.");
  bots.script(desk, { key: "cross-go", match: ["CROSS-GO"], steps: [ask(press, "Stamp", "CROSS-STAMP: cut it")], reply: "Asked." }, { key: "cross-read", ...ended });
  bots.script(press, { key: "cross-stamp", match: ["CROSS-STAMP"], steps: [{ tool: "attach_file", arguments: { path: stamp } }], readyFile: bots.gate("stamp-runs"), gateFile: bots.gate("stamp"), reply: "The stamp is cut." });
  await bots.say(desk, "CROSS-GO");
  await bots.reached("stamp-runs");
  await soon(() => states(desk)).toEqual({ Stamp: "working" });
  const hear = bots.wires[1]!.replaceAnswer((one) => one.route === "bot-job-state", { status: 504, error: "Too slow." });
  bots.open("stamp");
  await soon(() => states(press)).toEqual({ Stamp: "replied" });
  expect((await bots.api(here, "POST", `bots/${desk.id}/bot-jobs/${await jobId(desk, "Stamp")}/stop`)).body).toEqual({ stopped: true });

  await soon(() => states(desk)).toEqual({ Stamp: "replied" });
  hear();
  expect(await states(press)).toEqual({ Stamp: "replied" });
  expect((await bots.messages(here, desk.threadId)).findLast((row) => row.jobPart?.part === "answer")!.text).toContain("The stamp is cut.");
  expect(readFileSync(join(here.dataDir, "workspaces", desk.id, "from-bots", "Stamp", "stamp.txt"), "utf8")).toBe("A round stamp.");
  await bots.settled(desk);
  expect(bots.ran("cross-read")).toBe(0);
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it("waits for a device that is off, and gets the answer once it is back, also after a restart in the middle", async () => {
  const [desk, press] = await pair("Off");
  bots.script(desk, { key: "off-go", match: ["OFF-GO"], steps: [ask(press, "Chart", "OFF-CHART: draw the chart")], reply: "Asked." }, { key: "off-read", ...ended });
  bots.script(press,
    { key: "off-chart", match: ["OFF-CHART"], steps: [{ tool: "start_thread", arguments: { title: "Chart lines", message: "OFF-PART: draw them" } }], reply: "I've started a subagent." },
    { key: "off-part", match: ["OFF-PART"], readyFile: bots.gate("chart-part"), gateFile: bots.gate("chart"), reply: "Six lines." },
    { key: "off-part-again", match: ["Takodachi restarted while", "OFF-PART"], reply: "Six lines." },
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
