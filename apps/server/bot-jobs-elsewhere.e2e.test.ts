import { mkdirSync } from "node:fs";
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

/** One bot on each device, once each device lists the other's. */
async function pair(name: string, level?: "ask"): Promise<[ScriptedBot, ScriptedBot]> {
  const desk = await bots.bot(here, `${name} Desk`), press = await bots.bot(there, `${name} Press`, level);
  const lists = async (server: LinkedServer, bot: ScriptedBot) => (await bots.api(server, "GET", "bots?messages=0")).body.bots.some((one: { id: string; deviceOffline?: boolean }) => one.id === bot.id && one.deviceOffline === false);
  await soon(async () => await lists(here, press) && await lists(there, desk)).toEqual(true);
  return [desk, press];
}

beforeAll(async () => {
  bots = await launchScriptedBots(["desktop-d", "server-a"]);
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
  const at = (await bots.jobLines(desk)).find((line) => line.title === "Card")!.at!, [half] = await bots.half(press, desk);
  expect(at).toMatchObject({ botId: press.id, threadId: half!.threadId });
  const { requestId } = (await bots.messages(there, at.threadId)).find((row) => row.id === at.messageId)!.card!;
  expect((await bots.api(there, "POST", `threads/${at.threadId}/respond`, { requestId, behavior: "answer", message: "Thick paper" })).status).toBe(200);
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
