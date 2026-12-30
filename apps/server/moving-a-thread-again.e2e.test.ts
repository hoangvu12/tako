import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vite-plus/test";

import type { LinkedServer } from "./testing/linked-servers.ts";
import { launchScriptedBots, soon, type ScriptedBot, type ScriptedBots } from "./testing/scripted-bots.ts";
import { moveAsPerson } from "./testing/moved-threads.ts";
import { git, home } from "./testing/projects-on-two-computers.ts";
import { alwaysAllowBotsOn } from "./testing/your-computer.ts";

let bots: ScriptedBots, laptop: LinkedServer, desk: LinkedServer, attic: LinkedServer;
beforeAll(async () => {
  process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
  bots = await launchScriptedBots(["laptop-l", "desk-d", "attic-a"], { wires: true });
  [laptop, desk, attic] = bots.servers as [LinkedServer, LinkedServer, LinkedServer];
  await alwaysAllowBotsOn(bots.servers);
  for (const server of bots.servers) mkdirSync(home(server), { recursive: true });
}, 120_000);
afterAll(async () => {
  delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
  await bots?.close();
}, 60_000);

function repository(name: string): string {
  const folder = join(home(laptop), name);
  mkdirSync(folder, { recursive: true });
  git(folder, "init", "-q", "-b", "main");
  writeFileSync(join(folder, "app.txt"), "one\n");
  git(folder, "add", "app.txt");
  git(folder, "commit", "-qm", "Start");
  return folder;
}
async function says(thread: ScriptedBot, server: LinkedServer, words: string): Promise<void> {
  bots.script(thread, { key: words, match: [words], reply: `Answer to ${words}` });
  await bots.say(thread, words);
  await soon(() => bots.turns(server).filter(({ planKey }) => planKey === words).length).toEqual(1);
  await soon(async () => (await bots.messages(laptop, thread.threadId)).filter(({ text }) => text === `Answer to ${words}`).length).toEqual(1);
  await bots.settledThread(thread, thread.threadId);
}
async function threadOf(name: string): Promise<ScriptedBot> {
  const bot = await bots.bot(laptop, name), made = await bots.api(laptop, "POST", `bots/${bot.id}/tasks`, { title: name, cwd: repository(name.toLowerCase()), select: false });
  const thread = { ...bot, threadId: made.body.task.threadId as string };
  await says(thread, laptop, `${name} FIRST`);
  return thread;
}
const ids = async () => new Map(((await bots.api(laptop, "GET", "devices")).body.devices as Array<{ id: string; name: string }>).map(({ id, name }) => [name, id]));
const rowsOf = async (thread: ScriptedBot) => (await bots.tasks(thread)).filter(({ threadId }) => threadId === thread.threadId);
const ask = (thread: ScriptedBot, device: string, from = laptop) => moveAsPerson(from, thread, device);
async function runsOn(thread: ScriptedBot, device: string): Promise<void> {
  const id = device === "laptop-l" ? undefined : (await ids()).get(device);
  await vi.waitFor(async () => expect((await rowsOf(thread)).map(({ hostedOn }) => hostedOn)).toEqual([id]), { timeout: 20_000, interval: 100 });
}
async function movesTo(thread: ScriptedBot, device: string): Promise<void> {
  await vi.waitFor(async () => expect(await ask(thread, device)).toMatchObject({ status: 200 }), { timeout: 20_000, interval: 300 });
  await runsOn(thread, device);
}
const lines = async (thread: ScriptedBot) => (await bots.messages(laptop, thread.threadId)).flatMap(({ event }) => (event?.kind === "moved" ? [`${event.state} ${event.name}`] : []));
async function folderOf(server: LinkedServer, thread: ScriptedBot): Promise<string> {
  return vi.waitFor(async () => {
    const tasks = (await bots.api(server, "GET", "bots?messages=0")).body.bots.flatMap((bot: { tasks: Array<{ threadId: string; cwd?: string }> }) => bot.tasks) as Array<{ threadId: string; cwd?: string }>;
    const folder = tasks.find((task) => task.threadId === thread.threadId)?.cwd;
    if (!folder) throw new Error(`${server.host} doesn't list the thread's folder yet`);
    return folder;
  }, { timeout: 20_000, interval: 50 });
}
const recordedOn = (server: LinkedServer, thread: ScriptedBot) => {
  const { hosted, started } = JSON.parse(readFileSync(join(server.dataDir, "remote-threads.json"), "utf8")) as Record<"hosted" | "started", Array<{ threadId: string }>>;
  return [hosted, started].map((rows) => rows.some(({ threadId }) => threadId === thread.threadId));
};

it("brings a thread home with what was done there, and sends it out again", async () => {
  const thread = await threadOf("Willow");
  await movesTo(thread, "desk-d");
  const there = await folderOf(desk, thread);
  writeFileSync(join(there, "app.txt"), "one\ntwo\n");
  git(there, "commit", "-qam", "Second line");
  writeFileSync(join(there, "draft.txt"), "draft\n");
  await says(thread, desk, "Willow AWAY");

  await movesTo(thread, "laptop-l");
  const back = await folderOf(laptop, thread);
  expect(git(back, "log", "-1", "--format=%s")).toBe("Second line");
  expect(readFileSync(join(back, "draft.txt"), "utf8")).toBe("draft\n");
  await says(thread, laptop, "Willow HOME");
  expect([recordedOn(laptop, thread), recordedOn(desk, thread)]).toEqual([[false, false], [false, false]]);

  await movesTo(thread, "desk-d");
  await says(thread, desk, "Willow AGAIN");
  expect(await lines(thread)).toEqual(["moved desk-d", "moved laptop-l", "moved desk-d"]);
  expect(await rowsOf(thread)).toHaveLength(1);
});

it("comes back at once when it is called back the moment it has arrived", async () => {
  const thread = await threadOf("Linden");
  const device = async () => (await rowsOf(thread))[0]?.hostedOn, desk = (await ids()).get("desk-d")!;
  for (const [to, there] of [["desk-d", desk], ["laptop-l", undefined], ["desk-d", desk], ["laptop-l", undefined]] as const) {
    await vi.waitFor(async () => expect(await ask(thread, to)).toMatchObject({ status: 200 }), { timeout: 20_000, interval: 20 });
    await vi.waitFor(async () => expect(await device()).toBe(there), { timeout: 20_000, interval: 20 });
  }
  expect(await lines(thread)).toEqual(["moved desk-d", "moved laptop-l", "moved desk-d", "moved laptop-l"]);
  await says(thread, laptop, "Linden HOME");
}, 60_000);

it("takes a thread on to a third computer and home from there, also after every computer started again", async () => {
  const thread = await threadOf("Alder");
  await movesTo(thread, "desk-d");
  await movesTo(thread, "attic-a");
  await says(thread, attic, "Alder THIRD");
  await Promise.all(bots.servers.map((server) => server.stopKeepingTailscaleOnline("SIGKILL")));
  await Promise.all(bots.servers.map((server) => server.start()));
  await runsOn(thread, "attic-a");
  await says(thread, attic, "Alder STILL");
  await movesTo(thread, "laptop-l");
  await says(thread, laptop, "Alder HOME");
  expect(await rowsOf(thread)).toHaveLength(1);
});

it("lets the bot bring its own thread back, and go on at home by itself", async () => {
  const thread = await threadOf("Rowan");
  await movesTo(thread, "desk-d");
  bots.script(thread,
    { key: "rowan-back", match: ["Rowan BACK"], steps: [{ tool: "tako_action", arguments: { action: "thread.move-to-device", input: { id: thread.id, threadId: thread.threadId, device: "laptop-l" } }, anyOutcome: true }], reply: "Coming back." },
    { key: "rowan-on", match: ["This thread runs on laptop-l now"], reply: "I'm on the laptop again." });
  await bots.say(thread, "Rowan BACK");
  await runsOn(thread, "laptop-l");
  await soon(() => bots.turns(laptop).filter(({ planKey }) => planKey === "rowan-on").length).toEqual(1);
  await soon(async () => (await bots.messages(laptop, thread.threadId)).map(({ text }) => text)).toEqual(expect.arrayContaining(["Coming back.", "I'm on the laptop again."]));
});

it("gives a bot the result of its thread once, wherever the thread has been", async () => {
  const bot = await bots.bot(laptop, "Maple"), folder = repository("maple");
  bots.script(bot,
    { key: "maple-go", match: ["MAPLE-GO"], steps: [{ tool: "start_thread", arguments: { title: "Sweeping", message: "MAPLE-WORK", project: folder } }], reply: "Started." },
    { key: "maple-work", match: ["MAPLE-WORK"], reply: "Swept the path." },
    { key: "maple-back", match: ["#Sweeping"], repeat: true, reply: "Thanks." });
  await bots.say(bot, "MAPLE-GO");
  const results = async () => (await bots.messages(laptop, bot.threadId)).filter(({ role, text }) => role === "user" && text?.startsWith("#Sweeping")).map(({ text }) => text!.split("\n\n").at(-1));
  await soon(results).toEqual(["Swept the path."]);
  const thread = { ...bot, threadId: (await bots.tasks(bot)).find((task) => task.title === "Sweeping")!.threadId };
  await bots.settledThread(bot, thread.threadId);
  await movesTo(thread, "desk-d");
  await movesTo(thread, "attic-a");
  await says(thread, attic, "Sweep the ROOF");
  await soon(results).toEqual(["Swept the path.", "Answer to Sweep the ROOF"]);
  await movesTo(thread, "laptop-l");
  await says(thread, laptop, "Sweep the YARD");
  await soon(results).toEqual(["Swept the path.", "Answer to Sweep the ROOF", "Answer to Sweep the YARD"]);
});

it.each([
  { name: "Aspen", to: "attic-a", wire: 2, route: "thread-move-live", answer: { status: 503, error: "attic-a did not answer." } },
  { name: "Cedar", to: "attic-a", wire: 0, route: "thread-moved-to", answer: { status: 502, error: "The link broke." } },
  { name: "Larch", to: "laptop-l", wire: 0, route: "thread-move-live", answer: { status: 503, error: "laptop-l did not answer." } },
  { name: "Birch", to: "laptop-l", wire: 0, route: "thread-move-arrive", answer: { status: 502, error: "The link broke." } },
])("stays where it is and works on when $route to $to fails", async ({ name, to, wire, route, answer }) => {
  const thread = await threadOf(name);
  await movesTo(thread, "desk-d");
  const mend = bots.wires[wire]!.answerInstead((sent) => sent.route === route, answer);
  onTestFinished(mend);
  await vi.waitFor(async () => expect(await ask(thread, to)).toMatchObject({ status: 200 }), { timeout: 20_000, interval: 300 });
  await soon(() => lines(thread)).toEqual(["moved desk-d", `stayed ${to}`]);
  mend();
  await runsOn(thread, "desk-d");
  await says(thread, desk, `${name} STAYS`);
  await movesTo(thread, to);
  await says(thread, to === "attic-a" ? attic : laptop, `${name} GOES`);
  expect(await rowsOf(thread)).toHaveLength(1);
});

it.each([{ name: "Spruce", server: () => desk }, { name: "Hemlock", server: () => laptop }])("comes home once when a computer stops at the last step ($name)", async ({ name, server }) => {
  const thread = await threadOf(name);
  await movesTo(thread, "desk-d");
  const passed = bots.wires[0]!.passed.length, letGo = bots.wires[0]!.hold(({ route }) => route === "thread-move-live");
  await vi.waitFor(async () => expect(await ask(thread, "laptop-l")).toMatchObject({ status: 200 }), { timeout: 20_000, interval: 300 });
  await soon(() => bots.wires[0]!.passed.slice(passed).some(({ route }) => route === "thread-move-live")).toEqual(true);
  await server().stopKeepingTailscaleOnline("SIGKILL");
  letGo();
  await server().start();
  await runsOn(thread, "laptop-l");
  await says(thread, laptop, `${name} HOME`);
  expect(await rowsOf(thread)).toHaveLength(1);
});

const heard = async (thread: ScriptedBot, title: string, server = laptop) => (await bots.messages(server, thread.threadId)).filter(({ role, text }) => role === "user" && text?.startsWith(`#${title}`)).map(({ text }) => text!.split("\n\n").at(-1));
async function opened(from: ScriptedBot, title: string, project: string, device?: string): Promise<ScriptedBot> {
  bots.script(from,
    { key: `${title}-go`, match: [`OPEN ${title}`], steps: [{ tool: "start_thread", arguments: { title, message: `${title} WORK`, project, ...(device ? { device } : {}) } }], reply: "Started." },
    { key: `${title}-work`, match: [`${title} WORK`], reply: `${title} is done.` },
    { key: `${title}-back`, match: [`#${title}`], repeat: true, reply: "Thanks." });
  await bots.say(from, `OPEN ${title}`);
  await soon(() => heard(from, title)).toEqual([`${title} is done.`]);
  const thread = { ...from, threadId: (await bots.tasks(from)).find((task) => task.title === title)!.threadId };
  await bots.settledThread(from, thread.threadId);
  return thread;
}

it("still gives its bot the results of a thread that was opened on another computer and came home", async () => {
  const bot = await bots.bot(laptop, "Fir"), thread = await opened(bot, "Weeding", repository("fir"), "desk-d");
  await runsOn(thread, "desk-d");
  await movesTo(thread, "laptop-l");
  await says(thread, laptop, "Weed the BEDS");
  await soon(() => heard(bot, "Weeding")).toEqual(["Weeding is done.", "Answer to Weed the BEDS"]);
  await movesTo(thread, "desk-d");
});

it("lets go of a thread that went on elsewhere while the computer it had left was off", async () => {
  const bot = await bots.bot(laptop, "Elm"), thread = await opened(bot, "Raking", repository("elm"));
  await movesTo(thread, "desk-d");
  const answers = bots.wires[0]!.replaceAnswer(({ route }) => route === "thread-move-live", { status: 504, error: "laptop-l took too long." });
  await vi.waitFor(async () => expect(await ask(thread, "laptop-l")).toMatchObject({ status: 200 }), { timeout: 20_000, interval: 300 });
  await soon(async () => (await lines(thread)).at(-1)).toEqual("moved laptop-l");
  await desk.stopKeepingTailscaleOnline("SIGKILL");
  answers();
  await runsOn(thread, "laptop-l");
  await movesTo(thread, "attic-a");
  await desk.start();
  await soon(async () => (await bots.api(desk, "GET", "bots?messages=0")).body.bots.some(({ tasks }: { tasks?: Array<{ threadId: string; hostedOn?: string }> }) => tasks?.some((task) => task.threadId === thread.threadId && task.hostedOn === undefined))).toEqual(false);
  await soon(() => recordedOn(desk, thread)).toEqual([false, false]);
  await runsOn(thread, "attic-a");
  await says(thread, attic, "Rake the LAWN");
  await soon(() => heard(bot, "Raking")).toEqual(["Raking is done.", "Answer to Rake the LAWN"]);
});

it("moves on only once its last answer has reached its bot", async () => {
  const bot = await bots.bot(laptop, "Yew"), thread = await opened(bot, "Pruning", repository("yew"));
  await movesTo(thread, "desk-d");
  const mend = bots.wires[0]!.answerInstead(({ route }) => route === "report-remote-thread", { status: 503, error: "laptop-l did not answer." });
  onTestFinished(mend);
  await says(thread, desk, "Prune the HEDGE");
  await vi.waitFor(async () => expect(await ask(thread, "attic-a")).toMatchObject({ status: 200 }), { timeout: 20_000, interval: 300 });
  mend();
  await runsOn(thread, "attic-a");
  await soon(() => heard(bot, "Pruning")).toEqual(["Pruning is done.", "Answer to Prune the HEDGE"]);
});

it("works on the computer its bot has left, when it is brought back there", async () => {
  const thread = await threadOf("Hazel");
  await movesTo(thread, "attic-a");
  const to = (await ids()).get("desk-d")!, asked = await bots.api(laptop, "POST", `device-moves/${thread.id}`, { deviceId: to });
  if (asked.body.confirm) await bots.api(laptop, "POST", `device-moves/${thread.id}`, { deviceId: to, confirm: asked.body.confirm });
  await soon(async () => (await bots.api(desk, "GET", "bots?messages=0")).body.bots.some(({ id, runsOn: elsewhere }: { id: string; runsOn?: string }) => id === thread.id && !elsewhere)).toEqual(true);
  await vi.waitFor(async () => expect(await ask(thread, "laptop-l", desk)).toMatchObject({ status: 200 }), { timeout: 20_000, interval: 300 });
  await soon(async () => (await lines(thread)).at(-1)).toEqual("moved laptop-l");
  await says(thread, laptop, "Hazel BACK");
  await vi.waitFor(async () => expect(await ask(thread, "attic-a", desk)).toMatchObject({ status: 200 }), { timeout: 20_000, interval: 300 });
  await soon(async () => (await lines(thread)).at(-1)).toEqual("moved attic-a");
});

it("brings a thread and the thread it opened home, and the one still answers the other", async () => {
  const thread = await threadOf("Holly");
  await movesTo(thread, "desk-d");
  const helper = await opened(thread, "Mulching", await folderOf(desk, thread));
  await movesTo(thread, "laptop-l");
  await movesTo(helper, "laptop-l");
  await says(helper, laptop, "Mulch the ROSES");
  await soon(() => heard(thread, "Mulching")).toEqual(["Mulching is done.", "Answer to Mulch the ROSES"]);
});
