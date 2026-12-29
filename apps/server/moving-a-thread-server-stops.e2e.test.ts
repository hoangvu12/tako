import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vite-plus/test";

import type { LinkedServer } from "./testing/linked-servers.ts";
import { move, movedThere, moves, runsThere, stayedHere, threadIn } from "./testing/moved-threads.ts";
import { bots, here, projectsOnTwoComputers, repository, there } from "./testing/projects-on-two-computers.ts";
import { soon } from "./testing/scripted-bots.ts";

projectsOnTwoComputers();

const on = (route: string) => (sent: { route: string }) => sent.route === route;
const waitingThere = () => readdirSync(join(there.dataDir, "thread-moves-in"));
async function changedThread(title: string) {
  const folder = repository(title.toLowerCase()), thread = await threadIn(await bots.bot(here, title), folder, title);
  writeFileSync(join(folder, "app.txt"), "changed\n");
  return thread;
}
const kill = (server: LinkedServer) => server.stopKeepingTailscaleOnline("SIGKILL");
async function moveUntil(thread: Awaited<ReturnType<typeof changedThread>>, wire: number, route: string) {
  const passed = bots.wires[wire]!.passed.length, letGo = bots.wires[wire]!.hold(on(route));
  expect(await move(thread)).toMatchObject({ status: 200 });
  await soon(() => bots.wires[wire]!.passed.slice(passed).some(on(route))).toEqual(true);
  return letGo;
}

it("stays when this computer stops while the bot still works", async () => {
  const thread = await changedThread("Early");
  bots.script(thread, { key: "early-long", match: ["Early LONG"], repeat: true, readyFile: bots.gate("early-runs"), gateFile: bots.gate("early"), reply: "Long done." });
  await bots.say(thread, "Early LONG");
  await bots.reached("early-runs");
  expect(await move(thread)).toMatchObject({ status: 200 });
  await kill(here);
  bots.open("early");
  await here.start();
  await bots.settledThread(thread, thread.threadId);
  await stayedHere(thread, "Early", /restarted/);
});

it.each([{ title: "Source", server: () => here, why: /restarted/ }, { title: "Target", server: () => there, why: /./ }])("stays when the $title stops while the work is sent", async ({ title, server, why }) => {
  const thread = await changedThread(title), letGo = await moveUntil(thread, 0, "carried-file");
  await kill(server());
  letGo();
  await server().start();
  await stayedHere(thread, title, why);
  await soon(waitingThere).toEqual([]);
});

it.each([{ title: "Leaver", server: () => here }, { title: "Receiver", server: () => there }])("ends up there once when the $title stops at the last step", async ({ title, server }) => {
  const thread = await changedThread(title), letGo = await moveUntil(thread, 1, "thread-move-live");
  await kill(server());
  letGo();
  await server().start();
  await movedThere(thread, title);
  await soon(waitingThere).toEqual([]);
});

it("keeps a moved thread there when both computers start again", async () => {
  const thread = await changedThread("Settled");
  expect(await move(thread)).toMatchObject({ status: 200 });
  await runsThere(thread);
  await soon(async () => (await moves(thread)).length).toEqual(1);
  await Promise.all([kill(here), kill(there)]);
  await Promise.all([here.start(), there.start()]);
  await movedThere(thread, "Settled");
});

it("goes on there again when that computer stops during its first turn there", async () => {
  const thread = await changedThread("Halfway");
  bots.script(thread,
    { key: "halfway-long", match: ["Halfway LONG"], gateFile: bots.gate("halfway"), reply: "First half done." },
    { key: "halfway-on", match: ["This thread runs on server-a now"], repeat: true, readyFile: bots.gate("halfway-there"), gateFile: bots.gate("halfway-on"), reply: "All done there." });
  await bots.say(thread, "Halfway LONG");
  await soon(async () => (await bots.tasks(thread)).find(({ threadId }) => threadId === thread.threadId)?.busy).toEqual(true);
  expect(await move(thread)).toMatchObject({ status: 200 });
  bots.open("halfway");
  await bots.reached("halfway-there");
  await kill(there);
  bots.open("halfway-on");
  await there.start();
  await vi.waitFor(async () => expect((await bots.messages(here, thread.threadId)).map(({ text }) => text)).toContain("All done there."), { timeout: 30_000, interval: 200 });
});
