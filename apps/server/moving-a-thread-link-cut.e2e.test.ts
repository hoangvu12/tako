import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, it, onTestFinished } from "vite-plus/test";

import { move, movedThere, runsThere, stayedHere, threadIn } from "./testing/moved-threads.ts";
import { bots, here, projectsOnTwoComputers, repository, there } from "./testing/projects-on-two-computers.ts";
import { soon } from "./testing/scripted-bots.ts";

projectsOnTwoComputers();

const cut = { status: 502, error: "The link broke." };
const on = (route: string) => (sent: { route: string }) => sent.route === route;
const waitingThere = () => readdirSync(join(there.dataDir, "thread-moves-in"));
async function changedThread(title: string) {
  const folder = repository(title.toLowerCase()), thread = await threadIn(await bots.bot(here, title), folder, title);
  writeFileSync(join(folder, "app.txt"), "changed\n");
  return thread;
}

it.each([
  { title: "Looking", step: () => bots.wires[1]!.answerInstead(on("thread-move-look"), cut) },
  { title: "Sending", step: () => bots.wires[1]!.answerInstead(on("thread-move-arrive"), cut) },
  { title: "Fetching", step: () => bots.wires[0]!.answerInstead(on("carried-file"), cut) },
  { title: "Leaving", step: () => bots.wires[1]!.answerInstead(on("thread-move-live"), { status: 503, error: "server-a did not answer." }) },
  { title: "Arriving", step: () => bots.wires[1]!.replaceAnswer(on("thread-move-arrive"), cut) },
])("stays and works on when the link breaks while $title", async ({ title, step }) => {
  const thread = await changedThread(title), mend = step();
  onTestFinished(mend);
  expect(await move(thread)).toMatchObject({ status: 200 });
  await stayedHere(thread, title, /./);
  mend();
  await soon(waitingThere).toEqual([]);
});

it.each([
  { title: "Asking", step: () => bots.wires[1]!.answerInstead(on("thread-move-live"), cut) },
  { title: "Answering", step: () => bots.wires[1]!.replaceAnswer(on("thread-move-live"), cut) },
])("ends up there once when the link breaks while $title for the last step", async ({ title, step }) => {
  const thread = await changedThread(title), mend = step(), passed = bots.wires[1]!.passed.length;
  onTestFinished(mend);
  expect(await move(thread)).toMatchObject({ status: 200 });
  await soon(() => bots.wires[1]!.passed.slice(passed).filter(on("thread-move-live")).length > 1).toEqual(true);
  mend();
  await movedThere(thread, title);
  await soon(waitingThere).toEqual([]);
});

it("tells a bot that its message can't go along while its thread is on the last step", async () => {
  const bot = await bots.bot(here, "Hazel"), folder = repository("hazel");
  bots.script(bot,
    { key: "hazel-go", match: ["HAZEL-GO"], steps: [{ tool: "start_thread", arguments: { title: "Raking", message: "HAZEL-WORK", project: folder } }], reply: "Started." },
    { key: "hazel-work", match: ["HAZEL-WORK"], reply: "Raked." },
    { key: "hazel-back", match: ["#Raking"], repeat: true, reply: "Thanks." });
  await bots.say(bot, "HAZEL-GO");
  await soon(() => bots.ran("hazel-back")).toEqual(1);
  await bots.settledThread(bot, bot.threadId);
  const thread = { ...bot, threadId: (await bots.tasks(bot)).find((task) => task.title === "Raking")!.threadId };
  await bots.settledThread(bot, thread.threadId);
  const passed = bots.wires[1]!.passed.length, letGo = bots.wires[1]!.hold(on("thread-move-live"));
  expect(await move(thread)).toMatchObject({ status: 200 });
  await soon(() => bots.wires[1]!.passed.slice(passed).some(on("thread-move-live"))).toEqual(true);
  bots.script(bot, { key: "hazel-tell", match: ["HAZEL-TELL"], steps: [{ tool: "message_thread", arguments: { thread_id: thread.threadId, message: "Rake again" }, anyOutcome: true }], reply: "Told." });
  await bots.say(bot, "HAZEL-TELL");
  await soon(() => bots.ran("hazel-tell")).toEqual(1);
  expect(bots.told("hazel-tell").join()).toMatch(/moving to another device/);
  letGo();
  await runsThere(thread);
});

it("stays when the chat's file can't be put down there", async () => {
  const thread = await threadIn(await bots.bot(here, "Laurel"), repository("laurel"), "Laurel");
  const upload = await fetch(`${here.url}/api/files?name=plan.txt`, { method: "POST", headers: { "content-type": "text/plain" }, body: "plan" });
  const { path } = await upload.json() as { path: string };
  bots.script(thread, { key: "laurel-file", match: ["Laurel FILE"], reply: "Seen." });
  await bots.say(thread, `Laurel FILE\n\n<attached-file path="${path}" name="plan.txt" />`);
  await soon(() => bots.ran("laurel-file")).toEqual(1);
  await bots.settledThread(thread, thread.threadId);
  mkdirSync(join(there.dataDir, "attachments", basename(path)), { recursive: true });
  expect(await move(thread)).toMatchObject({ status: 200 });
  await stayedHere(thread, "Laurel", /./);
  await soon(waitingThere).toEqual([]);
});

it("clears what arrives after the person wrote", async () => {
  const thread = await changedThread("Late"), arrive = bots.wires[0]!.hold(on("carried-file"));
  expect(await move(thread)).toMatchObject({ status: 200 });
  await soon(() => bots.wires[0]!.passed.some(on("carried-file"))).toEqual(true);
  bots.script(thread, { key: "late-more", match: ["Late MORE"], reply: "Still here." });
  await bots.say(thread, "Late MORE");
  await soon(() => bots.turns(here).filter(({ planKey }) => planKey === "late-more").length).toEqual(1);
  arrive();
  await soon(waitingThere).toEqual([]);
  await soon(() => bots.wires[1]!.passed.some((sent) => sent.route === "thread-move-drop" && sent.ended)).toEqual(true);
  expect(existsSync(join(there.dataDir, "thread-moves-in"))).toBe(true);
});
