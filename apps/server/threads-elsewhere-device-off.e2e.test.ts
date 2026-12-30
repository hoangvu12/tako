import { expect, it } from "vite-plus/test";

import { soon } from "./testing/scripted-bots.ts";
import { bots, here, there, start, botsOnTwoDevices } from "./testing/bots-on-two-devices.ts";

botsOnTwoDevices();

it("starts a bot's thread there, and what that thread opens itself, once the bot's own device answers, tells both openers so, and passes on a refusal", async () => {
  const desk = await bots.bot(here, "Slow Desk");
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
  const desk = await bots.bot(here, "Nest Desk");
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

it("wakes a bot's thread there with its subagent's result once the bot's own device answers, also after a restart there or while it still counts as online, and passes on a refusal", async () => {
  const desk = await bots.bot(here, "Late Desk");
  bots.script(desk,
    { key: "late-go", match: ["LATE-GO"], steps: [start("Survey", "LATE-SURVEY: go", there.host)], reply: "Started." },
    { key: "late-survey", match: ["LATE-SURVEY"], steps: [start("Count", "LATE-COUNT: count them")], reply: "Counting." },
    { key: "late-count", match: ["LATE-COUNT"], readyFile: bots.gate("late-runs"), gateFile: bots.gate("late"), reply: "Forty." },
    { key: "late-answer", match: ["#Count finished", "Forty."], steps: [start("Check", "LATE-CHECK: count again")], reply: "Checking." },
    { key: "late-check", match: ["LATE-CHECK"], readyFile: bots.gate("late-checks"), gateFile: bots.gate("late-again"), reply: "Forty indeed." }, { key: "late-told", match: ["#Check finished"], reply: "There are forty." },
    { key: "late-read", match: ["There are forty."], reply: "Noted." }, { key: "late-results", match: [" finished"], repeat: true, reply: "Noted." });
  await bots.say(desk, "LATE-GO");
  await bots.reached("late-runs");
  const surveyThere = async () => (await bots.tasks({ ...desk, server: there })).find((task) => task.title === "Survey")?.threadId;
  await soon(surveyThere).toEqual(expect.any(String));
  const survey = (await surveyThere())!;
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
  expect(bots.unplanned(desk)).toEqual([]);
}, 180_000);
