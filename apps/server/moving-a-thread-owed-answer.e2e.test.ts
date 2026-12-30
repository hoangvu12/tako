import { expect, it } from "vite-plus/test";

import { move, moves, runsThere, threadIn } from "./testing/moved-threads.ts";
import { bots, here, projectsOnTwoComputers, repository, there } from "./testing/projects-on-two-computers.ts";
import { soon, type ScriptedBot } from "./testing/scripted-bots.ts";

const HALF = "Roofs: slate, tile,", NEVER_SENT = "The roof holds.";
projectsOnTwoComputers({ FAKE_CLAUDE_PLAIN_TEXT: NEVER_SENT, FAKE_CLAUDE_CUT_OFF_TEXT: HALF });

const saidIn = async (thread: ScriptedBot) => (await bots.messages(here, thread.threadId)).filter(({ role, kind }) => role === "bot" && kind === "text").map(({ text }) => text);
const turnsOn = (server: typeof here, thread: ScriptedBot) => bots.turns(server).filter(({ threadId }) => threadId === thread.threadId).map(({ planKey }) => planKey);

it("gives the person an answer they never got before the thread moves", async () => {
  const bot = await bots.bot(here, "Una"), thread = await threadIn(bot, repository("una"), "Una");
  bots.script(bot,
    { key: "una-unseen", match: ["Una LONG"], readyFile: bots.gate("una-works"), gateFile: bots.gate("una"), reply: NEVER_SENT },
    { key: "una-again", match: ["was written outside send_message"], reply: "Yes, the roof holds." },
    { key: "una-there", match: ["This thread runs on server-a now"], reply: "I'm on server-a now." });
  await bots.say(thread, "Una LONG");
  await bots.reached("una-works");
  expect(await move(thread)).toMatchObject({ status: 200 });
  bots.open("una");
  await runsThere(thread);
  await soon(() => saidIn(thread)).toEqual(["Looked at it.", "Yes, the roof holds.", "I'm on server-a now."]);
  expect([turnsOn(here, thread), turnsOn(there, thread)]).toEqual([["Una-first", "una-unseen", "una-again"], ["una-there"]]);
  expect(await moves(thread)).toEqual([{ kind: "moved", state: "moved", name: "server-a" }]);
});

it("finishes a cut-off answer before the thread moves", async () => {
  const bot = await bots.bot(here, "Cato"), folder = repository("cato");
  bots.script(bot,
    { key: "cato-go", match: ["CATO-GO"], steps: [{ tool: "start_thread", arguments: { title: "Roofs", message: "CATO-WORK", project: folder } }], reply: "Started." },
    { key: "cato-half", match: ["CATO-WORK"], readyFile: bots.gate("cato-works"), gateFile: bots.gate("cato"), reply: HALF },
    { key: "cato-rest", match: ["was cut off at the output limit"], reply: "thatch." },
    { key: "cato-there", match: ["This thread runs on server-a now"], reply: "I'm on server-a now." },
    { key: "cato-back", match: ["#Roofs"], repeat: true, reply: "Thanks." });
  await bots.say(bot, "CATO-GO");
  await bots.reached("cato-works");
  const thread = { ...bot, threadId: (await bots.tasks(bot)).find(({ title }) => title === "Roofs")!.threadId };
  expect(await move(thread)).toMatchObject({ status: 200 });
  bots.open("cato");
  await runsThere(thread);
  await soon(() => saidIn(thread)).toEqual([HALF, "thatch.", "I'm on server-a now."]);
  expect([turnsOn(here, thread), turnsOn(there, thread)]).toEqual([["cato-half", "cato-rest"], ["cato-there"]]);
});
