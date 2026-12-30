import { expect, it, onTestFinished } from "vite-plus/test";

import { move, moves, runsThere } from "./testing/moved-threads.ts";
import { bots, here, projectsOnTwoComputers, repository, there } from "./testing/projects-on-two-computers.ts";
import { soon, type ScriptedBot } from "./testing/scripted-bots.ts";

projectsOnTwoComputers();

const decides = (said: string, decision: Record<string, string>) => `${said}\n<tako-goal>${JSON.stringify(decision)}</tako-goal>`;
const turnsOn = (server: typeof here, thread: ScriptedBot) => bots.turns(server).filter(({ threadId }) => threadId === thread.threadId).map(({ planKey }) => planKey);
const goalIn = async (thread: ScriptedBot) => (await bots.messages(here, thread.threadId)).flatMap(({ goalRun }) => goalRun ? [[goalRun.status, goalRun.turnCount]] : []);

async function moveDuringGoal(name: string, secondTurn: Record<string, unknown> = {}, meanwhile?: (thread: ScriptedBot) => Promise<void>): Promise<ScriptedBot> {
  const bot = await bots.bot(here, name), project = repository(name.toLowerCase());
  bots.script(bot,
    { key: "go", match: [`${name} GO`], steps: [{ tool: "start_thread", arguments: { title: "Roofs", message: `${name} WORK`, project } }], reply: "Started." },
    { key: "ready", match: [`${name} WORK`], reply: "Ready." },
    { key: "one", match: ["This is turn 1 of"], readyFile: bots.gate(`${name}-works`), gateFile: bots.gate(name), reply: decides("One roof done.", { status: "continue", next: name, instruction: "Do the second roof" }) },
    { key: "two", match: ["Goal: Do all roofs", "This is turn 2 of"], ...secondTurn, reply: decides("Two roofs done.", { status: "continue", next: name, instruction: "Do the third roof" }) },
    { key: "three", match: ["This is turn 3 of"], reply: decides("All roofs done.", { status: "completed", detail: "All roofs done" }) },
    { key: "back", match: ["#Roofs"], repeat: true, reply: "Thanks." });
  await bots.say(bot, `${name} GO`);
  await soon(() => bots.turns(here).some(({ botId, planKey }) => botId === bot.id && planKey === "ready")).toEqual(true);
  const thread = { ...bot, threadId: (await bots.tasks(bot)).find(({ title }) => title === "Roofs")!.threadId };
  await bots.settledThread(bot, thread.threadId);
  expect((await bots.api(here, "POST", `bots/${bot.id}/messages`, { threadId: thread.threadId, text: "Do all roofs", mode: "goal" })).status).toBe(202);
  await bots.reached(`${name}-works`);
  expect(await move(thread)).toMatchObject({ status: 200 });
  await meanwhile?.(thread);
  bots.open(name);
  return thread;
}

it("moves between two replies of a goal, and the goal goes on there to its end", async () => {
  const thread = await moveDuringGoal("Gia");
  await runsThere(thread);
  await soon(() => goalIn(thread)).toEqual([["completed", 3]]);
  expect([turnsOn(here, thread), turnsOn(there, thread)]).toEqual([["ready", "one"], ["two", "three"]]);
  expect(bots.prompt("two")).toContain("This thread runs on server-a now");
  expect(await moves(thread)).toEqual([{ kind: "moved", state: "moved", name: "server-a" }]);
});

it("ends a goal that moved when the person presses Stop", async () => {
  const thread = await moveDuringGoal("Gus", { readyFile: bots.gate("gus-there"), gateFile: bots.gate("gus-never") });
  await bots.reached("gus-there");
  expect((await bots.api(here, "POST", `bots/${thread.id}/interrupt`, { threadId: thread.threadId })).status).toBe(200);
  await soon(() => goalIn(thread)).toEqual([["stopped", 2]]);
  await bots.settledThread(thread, thread.threadId);
  expect(turnsOn(there, thread)).not.toContain("three");
});

const on = (route: string) => (sent: { route: string }) => sent.route === route;
it.each([
  { name: "Ona", breaks: "on the first step", step: () => bots.wires[1]!.answerInstead(on("thread-move-look"), { status: 502, error: "The link broke." }) },
  { name: "Ned", breaks: "on the last step", step: () => bots.wires[1]!.answerInstead(on("thread-move-live"), { status: 503, error: "server-a did not answer." }) },
])("goes on with the goal here when the move fails $breaks", async ({ name, step }) => {
  onTestFinished(step());
  const thread = await moveDuringGoal(name);
  await soon(() => goalIn(thread)).toEqual([["completed", 3]]);
  expect([turnsOn(here, thread), turnsOn(there, thread)]).toEqual([["ready", "one", "two", "three"], []]);
  expect(await moves(thread)).toMatchObject([{ state: "stayed" }]);
});

it("goes on with the goal here when the person writes before the thread left", async () => {
  const thread = await moveDuringGoal("Pia", {}, async (asked) => {
    bots.script(asked, { key: "aside", match: ["Mind the gutters"], reply: "I will." });
    await bots.say(asked, "Mind the gutters");
  });
  await soon(() => goalIn(thread)).toEqual([["completed", 3]]);
  await soon(() => turnsOn(here, thread).toSorted()).toEqual(["aside", "one", "ready", "three", "two"]);
  expect([turnsOn(there, thread), await moves(thread)]).toMatchObject([[], [{ state: "stayed" }]]);
});
