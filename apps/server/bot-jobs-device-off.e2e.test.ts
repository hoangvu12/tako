import { expect, it } from "vite-plus/test";

import { type ScriptedBot, soon } from "./testing/scripted-bots.ts";
import { bots, here, there, ask, ended, states, start, jobId, pair, botsOnTwoDevices } from "./testing/bots-on-two-devices.ts";

botsOnTwoDevices();

it("stops a stopped job's subagent on another device once that device can be told, also after a restart here", async () => {
  const desk = await bots.bot(here, "Owed Desk"), press = await bots.bot(here, "Owed Press");
  bots.script(desk, { key: "owed-go", match: ["OWED-GO"], steps: [ask(press, "Kite", "OWED-KITE: build it")], reply: "Asked." });
  bots.script(press,
    { key: "owed-kite", match: ["OWED-KITE"], steps: [start("Kite tail", "OWED-TAIL: sew it", there.host)], reply: "I've started a subagent." },
    { key: "owed-tail", match: ["OWED-TAIL"], readyFile: bots.gate("tail-runs"), gateFile: bots.gate("no-tail"), reply: "Never said." });
  await bots.say(desk, "OWED-GO");
  await bots.reached("tail-runs");
  const sewing = async () => (await bots.tasks({ ...press, server: there })).some((task) => task.busy);
  await soon(sewing).toEqual(true);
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

it("stops with stop_thread all the jobs an earlier, finished request gave, on both devices with their threads, and leaves them to a plain stop and another bot's job alone", async () => {
  const desk = await bots.bot(here, "Late Desk"), near = await bots.bot(here, "Late Near"), other = await bots.bot(here, "Late Other");
  const far = await bots.bot(there, "Late Far");
  await soon(async () => (await bots.api(here, "GET", "bots?messages=0")).body.bots.some((one: { id: string; deviceOffline?: boolean }) => one.id === far.id && one.deviceOffline === false)).toEqual(true);
  const handOn = (to: ScriptedBot, title: string, message: string) => ({ arguments: { ...ask(to, title, message).arguments, reply: "none" } });
  const never = bots.gate("late-never");
  bots.script(desk,
    { key: "late-go", match: ["LATE-GO"], steps: [handOn(near, "Kiln", "LATE-KILN: fire it"), handOn(far, "Loom", "LATE-LOOM: weave it")], reply: "Both have it." },
    { key: "late-busy", match: ["LATE-BUSY"], readyFile: bots.gate("late-busy"), gateFile: never, reply: "Never said." },
    { key: "late-stop", match: ["LATE-STOP"], steps: [{ tool: "stop_thread", arguments: { all: true } }], reply: "Stopped." },
    { key: "late-again", match: ["LATE-AGAIN"], steps: [{ tool: "stop_thread", arguments: { all: true } }], reply: "Nothing left." });
  bots.script(other, { key: "late-other", match: ["LATE-OTHER"], steps: [handOn(near, "Oven", "LATE-OVEN: heat it")], reply: "Handed on." });
  const waitsForThread = (title: string) => [
    { key: `late-${title}`, match: [`LATE-${title.toUpperCase()}:`], steps: [start(`${title} part`, `LATE-PART-${title}`)], reply: "A thread does it." },
    { key: `late-part-${title}`, match: [`LATE-PART-${title}`], readyFile: bots.gate(`late-${title}`), gateFile: never, reply: "Never said." },
  ];
  bots.script(near, ...waitsForThread("Kiln"), ...waitsForThread("Oven"));
  bots.script(far, ...waitsForThread("Loom"));
  const working = async (bot: ScriptedBot) => (await bots.tasks(bot)).filter((task) => task.busy).map((task) => task.title).sort();

  await bots.say(other, "LATE-OTHER");
  await bots.reached("late-Oven");
  await bots.say(desk, "LATE-GO");
  await bots.reached("late-Kiln");
  await bots.reached("late-Loom");
  await bots.settled(desk);

  await bots.say(desk, "LATE-BUSY");
  await bots.reached("late-busy");
  expect((await bots.api(here, "POST", `bots/${desk.id}/interrupt`, { threadId: desk.threadId })).status).toBe(200);
  await bots.settled(desk);
  expect([await working(near), await working(far)]).toEqual([["Kiln part", "Oven part"], ["Loom part"]]);

  await bots.say(desk, "LATE-STOP");
  await soon(() => bots.told("late-stop")).toEqual(['Stopped: the job "Kiln" for Late Near; the job "Loom" for Late Far.']);
  await soon(async () => [await working(near), await working(far)]).toEqual([["Oven part"], []]);
  await soon(() => states(desk)).toEqual({ Kiln: "stopped", Loom: "stopped" });
  await bots.settled(desk);

  await bots.say(desk, "LATE-AGAIN");
  await soon(() => bots.told("late-again")).toEqual(["Nothing this chat started was running: no threads and no jobs for other bots."]);
  expect(await working(near)).toEqual(["Oven part"]);
  expect(bots.unplanned(desk, near, far, other)).toEqual([]);
}, 120_000);

it("doesn't call a job stopped while its device is off, says so again when asked again, and stops it once the device is back", async () => {
  const [desk, press] = await pair("Dark"), mate = await bots.bot(here, "Dark Mate");
  const stopAll = (key: string) => ({ key, match: [key.toUpperCase()], steps: [{ tool: "stop_thread", arguments: { all: true } }], reply: "Told you." });
  bots.script(desk, { key: "dark-go", match: ["DARK-GO"], steps: [ask(press, "Lamp", "DARK-LAMP: light it"), ask(mate, "Shade", "DARK-SHADE: sew it")].map((step) => ({ arguments: { ...step.arguments, reply: "none" } })), reply: "They have it." },
    stopAll("dark-first"), stopAll("dark-second"), stopAll("dark-third"));
  bots.script(mate, { key: "dark-shade", match: ["DARK-SHADE"], steps: [ask(press, "Cloth", "DARK-CLOTH: weave it")], reply: "Asked." });
  bots.script(press, ...["lamp", "cloth"].map((name) => ({ key: `dark-${name}`, match: [`DARK-${name.toUpperCase()}`], repeat: true, readyFile: bots.gate(`${name}-runs`), gateFile: bots.gate(`no-${name}`), reply: "Never said." })));
  await bots.say(desk, "DARK-GO");
  await bots.reached("lamp-runs");
  await bots.reached("cloth-runs");
  await bots.settled(desk);
  await there.stop();

  const unconfirmed = 'Couldn\'t confirm stopped: the job "Lamp" for Dark Press; the job "Cloth" for Dark Press. Tell the person these may still be running.';
  for (const [key, told] of [["dark-first", `Stopped: the job "Shade" for Dark Mate.\n${unconfirmed}`], ["dark-second", unconfirmed]] as const) {
    await bots.say(desk, key.toUpperCase());
    await soon(() => bots.told(key)).toEqual([told]);
    await bots.settled(desk);
  }

  await there.start();
  await soon(async () => [await states(press), (await bots.tasks(press)).some((task) => task.busy)]).toEqual([{ Lamp: "stopped", Cloth: "stopped" }, false]);
  await soon(() => states(desk)).toEqual({ Lamp: "stopped", Shade: "stopped" });
  await bots.say(desk, "DARK-THIRD");
  await soon(() => bots.told("dark-third")).toEqual(["Nothing this chat started was running: no threads and no jobs for other bots."]);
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
