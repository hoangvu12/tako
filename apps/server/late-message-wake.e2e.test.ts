import { afterEach, describe, expect, it } from "vite-plus/test";

import { hostTimeout } from "./testing/host-timeout.ts";
import { launchScriptedBots, soon, type ScriptedBot, type ScriptedBots } from "./testing/scripted-bots.ts";

const LATE = { FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_LATE_STEER_GATE: "unused" };
const NEVER_STARTS = { FAKE_CLAUDE_LATE_STEER_INIT_GATE: "/never" };

let bots: ScriptedBots;
afterEach(async () => { await bots.close(); }, 60_000);

async function leadWritesToWorkingHelper(env: NodeJS.ProcessEnv, helperTurn: object = {}): Promise<{ lead: ScriptedBot; helper: ScriptedBot }> {
  bots = await launchScriptedBots(["desktop-d"], { env: { ...LATE, ...env } });
  const lead = await bots.bot(bots.servers[0]!, "Lead", "full");
  bots.script(lead,
    { key: "lead-start", match: ["LEAD-START"], steps: [{ tool: "start_thread", arguments: { title: "Helper", message: "HELPER-COUNT: count the boxes" } }], reply: "Started." },
    { key: "helper-count", match: ["HELPER-COUNT"], readyFile: bots.gate("counting"), gateFile: bots.gate("counted"), reply: "Forty boxes.", ...helperTurn },
    { key: "helper-lids", match: ["HELPER-LIDS"], progress: "Counting the lids.", readyFile: bots.gate("lids-running"), gateFile: bots.gate("lids-counted"), reply: "Forty lids too." },
    { key: "results", match: [" finished"], repeat: true, reply: "Noted." });
  await bots.say(lead, "LEAD-START");
  await bots.reached("counting");
  await bots.settledThread(lead, lead.threadId);
  const helper = { ...lead, threadId: (await bots.tasks(lead)).find((task) => task.title === "Helper")!.threadId };
  bots.script(lead, { key: "lead-more", match: ["LEAD-MORE"], steps: [{ tool: "message_thread", arguments: { thread_id: helper.threadId, message: "HELPER-LIDS: count the lids too" } }], reply: "Passed on." });
  await bots.say(lead, "LEAD-MORE");
  await soon(() => bots.told("lead-more")).toEqual([expect.stringContaining("It is running, so it reads this at its next step.")]);
  return { lead, helper };
}

const saidIn = async (helper: ScriptedBot) => (await bots.messages(helper.server, helper.threadId)).filter((row) => row.role === "bot" && row.kind === "text").map((row) => row.text);
const askedForLids = async (helper: ScriptedBot) => (await bots.messages(helper.server, helper.threadId)).filter((row) => row.role === "user" && row.text?.includes("HELPER-LIDS")).length;

async function helperActsOnce(helper: ScriptedBot): Promise<void> {
  await bots.reached("lids-running");
  bots.open("lids-counted");
  await soon(() => bots.ran("helper-lids")).toEqual(1);
  await bots.settled(helper);
  expect(await saidIn(helper)).toEqual(["Forty boxes.", "Counting the lids.", "Forty lids too."]);
  expect(await askedForLids(helper)).toBe(1);
  expect(bots.unplanned(helper)).toEqual([]);
}

describe("a lead's message that reaches a helper as its turn ends", () => {
  it("is acted on when the helper's Claude is too slow to start it", async () => {
    const { helper } = await leadWritesToWorkingHelper(NEVER_STARTS);
    bots.open("counted");
    await helperActsOnce(helper);
  }, hostTimeout(150_000));

  it("is acted on when the helper's Claude dies before it starts it", async () => {
    const { helper } = await leadWritesToWorkingHelper({ FAKE_CLAUDE_LATE_STEER_DIES: "1" });
    bots.open("counted");
    await helperActsOnce(helper);
  }, hostTimeout(150_000));

  it("is not acted on again when the helper's Claude starts it while it is being stopped", async () => {
    const { helper } = await leadWritesToWorkingHelper({ ...NEVER_STARTS, FAKE_CLAUDE_LATE_STEER_ON_STOP: "1" });
    bots.open("lids-counted");
    bots.open("counted");
    await helperActsOnce(helper);
  }, hostTimeout(150_000));

  it("is acted on when the helper's Claude crashes and starts again", async () => {
    const { helper } = await leadWritesToWorkingHelper({ FAKE_CLAUDE_STEER_CRASH: "crashed", FAKE_CLAUDE_RETRY_SCALE: "0" });
    bots.open("counted");
    await helperActsOnce(helper);
  }, hostTimeout(150_000));

  it("starts no turn when the person stops the helper while its crashed Claude waits to start again", async () => {
    const { helper } = await leadWritesToWorkingHelper({ FAKE_CLAUDE_STEER_CRASH: "crashed", FAKE_CLAUDE_RETRY_SCALE: "1000" });
    bots.script(helper, { key: "helper-next", match: ["HELPER-NEXT"], reply: "Listening." });
    await soon(async () => (await bots.messages(helper.server, helper.threadId)).some((row) => row.tool?.name.includes("attempt 2"))).toEqual(true);
    expect((await bots.api(helper.server, "POST", `bots/${helper.id}/interrupt`, { threadId: helper.threadId })).status).toBe(200);
    await bots.settledThread(helper, helper.threadId);
    await bots.say(helper, "HELPER-NEXT");
    await soon(() => bots.ran("helper-next")).toEqual(1);
    await bots.settled(helper);
    expect(await saidIn(helper)).toEqual(["Listening."]);
    expect([bots.ran("helper-count"), bots.ran("helper-lids")]).toEqual([0, 0]);
    expect(bots.unplanned(helper)).toEqual([]);
  }, hostTimeout(150_000));

  it("is acted on when it came around the last reply, and only what the bot says on its own after that reply is stopped", async () => {
    const lastReply = { streamTools: true, steps: [{ tool: "send_message", arguments: { text: "Forty boxes.", end_turn: true } }] };
    const { lead, helper } = await leadWritesToWorkingHelper({}, { ...lastReply, reply: "" });
    bots.script(lead, { key: "lead-talks-on", match: ["LEAD-TALKS-ON"], ...lastReply, readyFile: bots.gate("replied"), gateFile: bots.gate("talks-on"), reply: "Shall I count anything else?" },
      { key: "lead-hears-person", match: ["LEAD-PERSON"], reply: "Yes, the lids." });
    bots.open("counted");
    await helperActsOnce(helper);

    await bots.settled(lead);
    await bots.say(lead, "LEAD-TALKS-ON");
    await bots.reached("replied");
    await bots.say(lead, "LEAD-PERSON");
    bots.open("talks-on");
    await soon(() => bots.ran("lead-hears-person")).toEqual(1);
    await bots.settled(lead);
    expect((await saidIn(lead)).at(-1)).toBe("Yes, the lids.");
  }, hostTimeout(150_000));

  it("changes a running job when the working bot's Claude never started the change", async () => {
    bots = await launchScriptedBots(["desktop-d"], { env: { ...LATE, ...NEVER_STARTS } });
    const desk = await bots.bot(bots.servers[0]!, "Desk"), press = await bots.bot(bots.servers[0]!, "Press");
    bots.script(press,
      { key: "menu", match: ["JOB-MENU"], readyFile: bots.gate("menu-runs"), gateFile: bots.gate("menu"), reply: "Menu printed." },
      { key: "blue", match: ["JOB-BLUE"], reply: "Menu printed on blue paper." });
    bots.script(desk, { key: "ask", match: ["DESK-GO"], steps: [{ arguments: { bot_ids: [press.id], title: "Menu", message: "JOB-MENU: print the menu" } }], reply: "Asked." }, { key: "answer", match: ["Read it with assignment_status"], repeat: true, reply: "Read it." });
    await bots.say(desk, "DESK-GO");
    await bots.reached("menu-runs");
    const job = (await bots.jobLines(desk)).find((line) => line.title === "Menu")!.id;
    bots.script(desk, { key: "change", match: ["DESK-BLUE"], steps: [{ arguments: { job, message: "JOB-BLUE: on blue paper" } }], reply: "Told them." });
    await bots.say(desk, "DESK-BLUE");
    await soon(() => bots.ran("change")).toEqual(1);
    bots.open("menu");
    await soon(() => bots.answers(desk)).toEqual(["Menu printed on blue paper."]);
    await bots.settled(press);
    expect([bots.ran("menu"), bots.ran("blue")]).toEqual([1, 1]);
    expect(bots.unplanned(desk, press)).toEqual([]);
  }, hostTimeout(150_000));
});
