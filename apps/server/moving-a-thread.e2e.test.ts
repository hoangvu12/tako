import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vite-plus/test";

import { move, moves, runsThere, stayedHere, threadIn } from "./testing/moved-threads.ts";
import { bots, folderThere, git, here, home, placeOf, projectsOnTwoComputers, reachesHost, onHost, repository, there } from "./testing/projects-on-two-computers.ts";
import { soon } from "./testing/scripted-bots.ts";

projectsOnTwoComputers();

it("moves a thread with its chat, commits, unfinished change and new file, and the next message goes on there", async () => {
  const folder = repository("orchard"), bot = await bots.bot(here, "Olive");
  reachesHost(there);
  onHost(folder);
  const thread = await threadIn(bot, folder, "Pruning");
  git(folder, "commit", "-q", "--allow-empty", "-m", "Not pushed yet");
  writeFileSync(join(folder, "app.txt"), "one\ntwo\n");
  writeFileSync(join(folder, "new.txt"), "new\n");
  writeFileSync(join(folder, ".gitignore"), ".env\n");
  writeFileSync(join(folder, ".env"), "SECRET=1\n");

  expect(await move(thread)).toMatchObject({ status: 200, body: { device: "server-a", afterReply: false } });
  await runsThere(thread);

  const cwd = folderThere(thread.threadId)!;
  expect(readFileSync(join(cwd, "app.txt"), "utf8")).toBe("one\ntwo\n");
  expect(readFileSync(join(cwd, "new.txt"), "utf8")).toBe("new\n");
  expect(existsSync(join(cwd, ".env"))).toBe(false);
  expect(git(cwd, "log", "-1", "--format=%s")).toBe("Not pushed yet");
  await soon(() => moves(thread)).toEqual([{ kind: "moved", state: "moved", name: "server-a" }]);

  bots.script(bot, { key: "pruning-next", match: ["Pruning NEXT"], reply: "Done there." });
  await bots.say(thread, "Pruning NEXT");
  await soon(() => bots.turns(there).filter(({ planKey }) => planKey === "pruning-next").length).toEqual(1);
  expect(bots.turns(here).some(({ planKey }) => planKey === "pruning-next")).toBe(false);
  await soon(async () => (await bots.messages(here, thread.threadId)).map(({ text }) => text)).toEqual(expect.arrayContaining(["Pruning FIRST", "Looked at it.", "Pruning NEXT", "Done there."]));
});

it("lets the bot finish its reply first, moves without a shared host, and goes on there by itself", async () => {
  const folder = repository("meadow"), bot = await bots.bot(here, "Clover"), thread = await threadIn(bot, folder, "Mowing");
  bots.script(bot,
    { key: "mowing-long", match: ["Mowing LONG"], gateFile: bots.gate("mowing"), reply: "First half done." },
    { key: "mowing-on", match: ["This thread runs on server-a now"], reply: "I'm on server-a now." });
  await bots.say(thread, "Mowing LONG");
  await soon(async () => (await bots.tasks(bot)).find((task) => task.threadId === thread.threadId)?.busy).toEqual(true);
  expect(await move(thread)).toMatchObject({ status: 200 });
  expect((await placeOf(here, thread.threadId))?.hostedOn).toBeUndefined();

  bots.open("mowing");
  await runsThere(thread);
  await soon(() => bots.turns(there).filter(({ planKey }) => planKey === "mowing-on").length).toEqual(1);
  await soon(async () => (await bots.messages(here, thread.threadId)).map(({ text }) => text)).toEqual(expect.arrayContaining(["First half done.", "I'm on server-a now."]));
});

it("brings the result of a thread the bot opened itself back once, from there", async () => {
  const bot = await bots.bot(here, "Heather"), folder = repository("heather");
  bots.script(bot,
    { key: "heather-go", match: ["HEATHER-GO"], steps: [{ tool: "start_thread", arguments: { title: "Weeding", message: "HEATHER-WORK", project: folder } }], reply: "Started." },
    { key: "heather-work", match: ["HEATHER-WORK"], readyFile: bots.gate("heather-runs"), gateFile: bots.gate("heather"), reply: "Half weeded." },
    { key: "heather-on", match: ["This thread runs on server-a now"], reply: "All weeded." },
    { key: "heather-back", match: ["#Weeding"], repeat: true, reply: "Thanks." });
  await bots.say(bot, "HEATHER-GO");
  await bots.reached("heather-runs");
  const threadId = (await bots.tasks(bot)).find((task) => task.title === "Weeding")!.threadId, thread = { ...bot, threadId };
  expect(await move(thread)).toMatchObject({ status: 200 });
  bots.open("heather");
  await runsThere(thread);
  const results = async () => (await bots.messages(here, bot.threadId)).filter(({ role, text }) => role === "user" && text?.startsWith("#Weeding")).map(({ text }) => text);
  await soon(async () => (await results()).some((text) => text!.includes("All weeded."))).toEqual(true);
  expect(await results()).toHaveLength(1);
});

it("tells a bot no old result again when the person moves its finished thread", async () => {
  const bot = await bots.bot(here, "Basil"), folder = repository("basil");
  bots.script(bot,
    { key: "basil-go", match: ["BASIL-GO"], steps: [{ tool: "start_thread", arguments: { title: "Digging", message: "BASIL-WORK", project: folder } }], reply: "Started." },
    { key: "basil-work", match: ["BASIL-WORK"], reply: "Dug it." },
    { key: "basil-back", match: ["#Digging"], repeat: true, reply: "Thanks." },
    { key: "basil-later", match: ["BASIL-LATER"], reply: "Later." });
  await bots.say(bot, "BASIL-GO");
  const results = async () => (await bots.messages(here, bot.threadId)).filter(({ role, text }) => role === "user" && text?.startsWith("#Digging"));
  await soon(async () => (await results()).length).toEqual(1);
  await bots.settledThread(bot, bot.threadId);
  const thread = { ...bot, threadId: (await bots.tasks(bot)).find((task) => task.title === "Digging")!.threadId };
  await bots.settledThread(bot, thread.threadId);
  expect(await move(thread)).toMatchObject({ status: 200 });
  await runsThere(thread);
  await soon(async () => (await moves(thread)).length).toEqual(1);
  await bots.say(bot, "BASIL-LATER");
  await soon(() => bots.ran("basil-later")).toEqual(1);
  await bots.settledThread(bot, bot.threadId);
  expect(await results()).toHaveLength(1);
});

it("moves a thread from the page of a computer its bot doesn't live on", async () => {
  const bot = await bots.bot(here, "Tansy"), thread = await threadIn(bot, repository("tansy"), "Tansy");
  await vi.waitFor(async () => expect(await bots.api(there, "POST", `bots/${bot.id}/tasks/${thread.threadId}/device`, { device: "server-a" })).toMatchObject({ status: 200 }), { timeout: 10_000 });
  await runsThere(thread);
});

it("still shows a page of the chat after the move", async () => {
  const bot = await bots.bot(here, "Aster"), thread = await threadIn(bot, repository("aster"), "Aster");
  bots.script(bot, { key: "aster-page", match: ["Aster PAGE"], steps: [{ tool: "show_html", arguments: { html: "<h1>Flower beds</h1>", title: "Beds" } }], reply: "Here." });
  await bots.say(thread, "Aster PAGE");
  await soon(() => bots.ran("aster-page")).toEqual(1);
  await bots.settledThread(bot, thread.threadId);
  const page = (await bots.messages(here, thread.threadId)).find(({ app }) => app)!;
  expect(await move(thread)).toMatchObject({ status: 200 });
  await runsThere(thread);
  await soon(async () => (await moves(thread)).length).toEqual(1);
  expect(await bots.api(there, "GET", `threads/${thread.threadId}/messages/${page.id}/app`)).toMatchObject({ status: 200, body: { srcdoc: expect.stringContaining("Flower beds") } });
});

it("stays when the person writes before it left", async () => {
  const folder = repository("pond"), bot = await bots.bot(here, "Reed"), thread = await threadIn(bot, folder, "Fishing");
  bots.script(bot,
    { key: "fishing-long", match: ["Fishing LONG"], gateFile: bots.gate("fishing"), reply: "Half done." },
    { key: "fishing-wait", match: ["Fishing WAIT"], repeat: true, reply: "Staying." });
  await bots.say(thread, "Fishing LONG");
  await soon(async () => (await bots.tasks(bot)).find((task) => task.threadId === thread.threadId)?.busy).toEqual(true);
  expect(await move(thread)).toMatchObject({ status: 200 });
  await bots.say(thread, "Fishing WAIT");
  bots.open("fishing");
  await soon(async () => (await bots.messages(here, thread.threadId)).some(({ text }) => text === "Staying." || text === "Half done.")).toEqual(true);
  await bots.settledThread(bot, thread.threadId);
  await soon(() => JSON.parse(readFileSync(join(here.dataDir, "thread-moves-out.json"), "utf8"))[thread.threadId]).toEqual(undefined);
  expect((await placeOf(here, thread.threadId))?.hostedOn).toBeUndefined();
  expect(folderThere(thread.threadId)).toBeUndefined();
  expect(await moves(thread)).toEqual([{ kind: "moved", state: "stayed", name: "server-a", why: "You wrote a message first." }]);
});

it("stays when the person stops the reply it waits for", async () => {
  const bot = await bots.bot(here, "Sedge"), thread = await threadIn(bot, repository("sedge"), "Sedge");
  bots.script(bot, { key: "sedge-long", match: ["Sedge LONG"], readyFile: bots.gate("sedge-runs"), gateFile: bots.gate("sedge-never"), reply: "Never said." });
  await bots.say(thread, "Sedge LONG");
  await bots.reached("sedge-runs");
  expect(await move(thread)).toMatchObject({ status: 200, body: { afterReply: true } });
  expect((await bots.api(here, "POST", `bots/${bot.id}/interrupt`, { threadId: thread.threadId })).status).toBe(200);
  await stayedHere(thread, "Sedge", /^You stopped it\.$/);
});

it("refuses the main chat and a thread without a project", async () => {
  const bot = await bots.bot(here, "Fern");
  const made = await bots.api(here, "POST", `bots/${bot.id}/tasks`, { title: "Chat", select: false });
  expect((await move(bot)).body.error).toContain("main chat");
  expect((await move({ ...bot, threadId: made.body.task.threadId })).body.error).toContain("no project");
  expect(existsSync(home(there))).toBe(true);
});
