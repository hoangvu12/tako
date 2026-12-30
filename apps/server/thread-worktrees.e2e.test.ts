import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { WireProject } from "../../packages/shared/projects.ts";
import type { LinkedServer } from "./testing/linked-servers.ts";
import { launchScriptedBots, type ScriptedBot, type ScriptedBots, soon } from "./testing/scripted-bots.ts";
import { checkingAt } from "./worktrees/folder.ts";

let bots: ScriptedBots;
let server: LinkedServer;
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const commit = (folder: string, name: string) => { writeFileSync(join(folder, name), `${name}\n`); git(folder, "add", "-A"); git(folder, "commit", "-qm", name); };
const start = (title: string, project: string, isolation?: "worktree") => ({ tool: "start_thread", arguments: { title, message: `${title} please`, project, ...(isolation ? { isolation } : {}) } });
const thread = async (bot: ScriptedBot, title: string) => (await bots.tasks(bot)).find((task) => task.title === title)!;
const projectsNow = async (): Promise<WireProject[]> => (await bots.api(server, "GET", "projects")).body.projects;
const FOUR_STARTS_MS = 60_000;
const finished = { match: ["finished [thread id"], repeat: true, reply: "Good." };

function repository(name: string): string {
  const host = bots.gate(`${name}.git`), folder = bots.gate(name);
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", host]);
  execFileSync("git", ["init", "-q", "-b", "main", folder]);
  commit(folder, "first.txt");
  git(folder, "remote", "add", "origin", host);
  git(folder, "push", "-q", "-u", "origin", "main");
  return folder;
}

beforeAll(async () => {
  bots = await launchScriptedBots(["desktop-w"], { env: { TAKO_WORKTREE_SWEEP_MS: "700" } });
  server = bots.servers[0]!;
}, 120_000);
afterAll(async () => { await bots?.close(); }, 60_000);

it.concurrent("gives each of three fixes its own worktree of the newest code with the setup command run in it, and a reader none", async () => {
  const desk = await bots.bot(server, "Fixer"), garden = repository("garden");
  const elsewhere = bots.gate("garden-elsewhere");
  git(garden, "clone", "-q", join(bots.gate("garden.git")), elsewhere);
  commit(elsewhere, "newest.txt");
  git(elsewhere, "push", "-q");
  writeFileSync(join(garden, ".env"), "SECRET=1\n");
  const { project } = (await bots.api(server, "POST", "projects", { path: garden })).body as { project: WireProject };
  const setupCommand = 'read -r line < "$TAKO_PROJECT/.env" && echo "$line" > .env && echo ready >> setup.log';
  bots.script(desk,
    { key: "fix-setup", match: ["FIX-SETUP"], steps: [{ tool: "tako_action", arguments: { action: "project.set-setup-command", input: { projectId: project.id, setupCommand } } }], reply: "Saved." },
    { key: "fix-go", timeoutMs: FOUR_STARTS_MS, match: ["FIX-GO"], steps: [start("Gate", garden, "worktree"), start("Bench", garden, "worktree"), start("Lamp", garden, "worktree"), start("Reader", garden)], reply: "Started." },
    ...["Gate", "Bench", "Lamp", "Reader"].map((title) => ({ key: `fix-${title}`, match: [`${title} please`], reply: `${title} done.` })),
    { key: "fix-end", ...finished });
  await bots.say(desk, "FIX-SETUP");
  await bots.settled(desk);
  expect((await projectsNow()).find(({ id }) => id === project.id)?.setupCommand).toBe(setupCommand);
  await bots.say(desk, "FIX-GO");
  await soon(() => ["Gate", "Bench", "Lamp", "Reader"].map((title) => bots.ran(`fix-${title}`))).toEqual([1, 1, 1, 1]);

  expect(bots.prompt("fix-Gate")).toContain("setup command ran in it");
  const apart = await Promise.all(["Gate", "Bench", "Lamp"].map(async (title) => (await thread(desk, title)).cwd!));
  expect(new Set(apart).size).toBe(3);
  for (const cwd of apart) {
    expect(readFileSync(join(cwd, "setup.log"), "utf8")).toBe("ready\n");
    expect(readFileSync(join(cwd, ".env"), "utf8")).toBe("SECRET=1\n");
    expect(existsSync(join(cwd, "newest.txt"))).toBe(true);
  }
  expect((await thread(desk, "Reader")).cwd).toBe(garden);
  expect(git(garden, "worktree", "list").split("\n")).toHaveLength(4);
  expect((await projectsNow()).filter(({ copies }) => copies.some(({ path }) => path === garden || apart.includes(path)))).toEqual([expect.objectContaining({ id: project.id, setupCommand })]);
  expect(new Set(await Promise.all(["Gate", "Bench", "Lamp", "Reader"].map(async (title) => (await thread(desk, title)).project)))).toEqual(new Set([project.id]));
  expect(bots.told("fix-go")[0]).toContain("newest code on the host");
  expect(bots.unplanned(desk)).toEqual([]);
}, 120_000);

it.concurrent("tells the bot when a project has no setup command, or when it fails", async () => {
  const desk = await bots.bot(server, "Setter"), shed = repository("shed");
  const { project } = (await bots.api(server, "POST", "projects", { path: shed })).body as { project: WireProject };
  bots.script(desk,
    { key: "bare-go", match: ["BARE-GO"], steps: [start("Bare", shed, "worktree")], reply: "Started." },
    { key: "bare", match: ["Bare please"], reply: "Done." },
    { key: "broken-go", match: ["BROKEN-GO"], steps: [start("Broken", shed, "worktree")], reply: "Started." },
    { key: "broken", match: ["Broken please"], reply: "Done." },
    { key: "bare-end", ...finished });
  await bots.say(desk, "BARE-GO");
  await soon(() => bots.ran("bare")).toEqual(1);
  expect(bots.prompt("bare")).toContain("project.set-setup-command");
  await bots.settled(desk);
  expect((await bots.api(server, "PATCH", `projects/${project.id}`, { setupCommand: "echo no such tool; exit 3" })).status).toBe(200);
  await bots.say(desk, "BROKEN-GO");
  await soon(() => bots.ran("broken")).toEqual(1);
  expect(bots.prompt("broken")).toContain("exit code 3");
  expect(bots.prompt("broken")).toContain("no such tool");
}, 120_000);

it.concurrent("clears a merged worktree, keeps one that works, one that waits for an answer and one with an uncommitted file, and brings a cleared one back", async () => {
  const desk = await bots.bot(server, "Clearer"), pond = repository("pond");
  const titles = ["Merged", "Draft", "Working", "Asking"];
  const { project } = (await bots.api(server, "POST", "projects", { path: pond })).body as { project: WireProject };
  bots.script(desk,
    { key: "clear-go", timeoutMs: FOUR_STARTS_MS, match: ["CLEAR-GO"], steps: titles.map((title) => start(title, pond, "worktree")), reply: "Started." },
    { key: "clear-Merged", match: ["Merged please"], reply: "Done." },
    { key: "clear-Draft", match: ["Draft please"], reply: "Done." },
    { key: "clear-Working", match: ["Working please"], readyFile: bots.gate("working-runs"), gateFile: bots.gate("working"), reply: "Done." },
    { key: "clear-Asking", match: ["Asking please"], steps: [{ server: "tako", tool: "ask_user", arguments: { question: "Which pond?", choices: ["Big", "Small"] } }], reply: "Asked." },
    { key: "clear-again", match: ["ONE-MORE"], reply: "Back." },
    { key: "clear-end", ...finished });
  await bots.say(desk, "CLEAR-GO");
  await bots.reached("working-runs");
  await soon(async () => (await Promise.all(titles.map((title) => thread(desk, title)))).every(Boolean)).toEqual(true);
  await soon(() => ["Merged", "Draft"].map((title) => bots.ran(`clear-${title}`))).toEqual([1, 1]);
  const folders = Object.fromEntries(await Promise.all(titles.map(async (title) => [title, (await thread(desk, title)).cwd!] as const)));
  await bots.settledThread(desk, (await thread(desk, "Merged")).threadId);
  for (const title of titles) commit(folders[title]!, `${title}.txt`);
  writeFileSync(join(folders.Draft!, "draft.txt"), "draft\n");
  const branch = git(folders.Merged!, "branch", "--show-current");
  for (const title of titles) git(pond, "merge", "-q", "--no-ff", "-m", title, git(folders[title]!, "branch", "--show-current"));
  git(pond, "push", "-q");
  const there = () => titles.filter((title) => existsSync(folders[title]!) || existsSync(checkingAt(folders[title]!)));
  await new Promise((done) => setTimeout(done, 2_500));
  expect(there()).toEqual(titles);

  expect((await bots.api(server, "PATCH", `projects/${project.id}`, { clearing: "own", clearingRules: { merged: true } })).status).toBe(200);
  await soon(there).toEqual(["Draft", "Working", "Asking"]);
  await new Promise((done) => setTimeout(done, 2_500));
  expect(there()).toEqual(["Draft", "Working", "Asking"]);

  const merged = await thread(desk, "Merged");
  expect((await bots.api(server, "PATCH", `projects/${project.id}`, { clearing: "off" })).status).toBe(200);
  expect((await bots.api(server, "POST", `bots/${desk.id}/messages`, { threadId: merged.threadId, text: "ONE-MORE" })).status).toBe(202);
  await soon(() => bots.ran("clear-again")).toEqual(1);
  expect(git(folders.Merged!, "branch", "--show-current")).toBe(branch);
  expect(existsSync(join(folders.Merged!, "Merged.txt"))).toBe(true);
  expect(bots.prompt("clear-again")).toContain("is back");
  bots.open("working");
}, 120_000);

it.concurrent("lets a thread that began in the project's folder move into a worktree and go on there", async () => {
  const desk = await bots.bot(server, "Mover"), barn = repository("barn");
  bots.script(desk,
    { key: "move-go", match: ["MOVE-GO"], steps: [start("Roof", barn)], reply: "Started." },
    { key: "move-roof", match: ["Roof please"], readyFile: bots.gate("roof-runs"), gateFile: bots.gate("roof"), reply: "Moving." },
    { key: "move-on", match: ["works in its own worktree now"], reply: "Roof fixed." },
    { key: "move-end", ...finished });
  await bots.say(desk, "MOVE-GO");
  await bots.reached("roof-runs");
  await soon(async () => (await thread(desk, "Roof"))?.cwd).toEqual(barn);
  const { threadId } = await thread(desk, "Roof");
  writeFileSync(join(barn, "draft.txt"), "draft\n");
  const moved = await bots.api(server, "POST", `bots/${desk.id}/tasks/${threadId}/worktree`);
  expect(moved.status).toBe(200);
  expect(moved.body.told).toContain("Uncommitted changes");
  expect((await thread(desk, "Roof")).cwd).toBe(barn);
  bots.open("roof");
  await soon(() => bots.ran("move-on")).toEqual(1);
  expect(bots.prompt("move-on")).toContain("no .env files");
  expect(bots.prompt("move-on")).toContain("Roof please");
  expect((await thread(desk, "Roof")).cwd).toBe(moved.body.path);
  expect(existsSync(join(moved.body.path, "draft.txt"))).toBe(false);
  await soon(() => bots.ran("move-end")).toEqual(1);
  expect(bots.prompt("move-end")).toContain("Roof fixed.");
  expect((await bots.api(server, "POST", `bots/${desk.id}/tasks/${threadId}/worktree`)).status).toBe(409);
  expect((await bots.api(server, "POST", `bots/${desk.id}/tasks/${desk.threadId}/worktree`)).status).toBe(409);
}, 120_000);

it.concurrent("stops a setup command with its thread, and runs it again when somebody writes", async () => {
  const desk = await bots.bot(server, "Stopper"), mill = repository("mill");
  const { project } = (await bots.api(server, "POST", "projects", { path: mill })).body as { project: WireProject };
  const runs = () => (existsSync(bots.gate("mill-runs")) ? readFileSync(bots.gate("mill-runs"), "utf8").trim().split("\n") : []);
  const setupCommand = `echo $$ >> "${bots.gate("mill-runs")}"; while [ ! -e "${bots.gate("mill-may-end")}" ]; do read -t 1 line < /dev/zero || :; done`;
  expect((await bots.api(server, "PATCH", `projects/${project.id}`, { setupCommand })).status).toBe(200);
  bots.script(desk,
    { key: "stop-go", match: ["STOP-GO"], steps: [start("Wheel", mill, "worktree")], reply: "Started." },
    { key: "stop-again", match: ["ONCE-MORE"], reply: "Wheel done." },
    { key: "stop-end", ...finished });
  await bots.say(desk, "STOP-GO");
  await soon(() => runs().length).toEqual(1);
  const { threadId } = await thread(desk, "Wheel");
  expect((await bots.api(server, "POST", `bots/${desk.id}/interrupt`, { threadId })).status).toBe(200);
  await bots.settledThread(desk, threadId);
  await soon(() => { try { process.kill(Number(runs()[0]), 0); return "runs"; } catch { return "gone"; } }).toEqual("gone");
  bots.open("mill-may-end");
  expect((await bots.api(server, "POST", `bots/${desk.id}/messages`, { threadId, text: "ONCE-MORE" })).status).toBe(202);
  await soon(() => bots.ran("stop-again")).toEqual(1);
  expect(runs()).toHaveLength(2);
  expect(bots.prompt("stop-again")).toContain("setup command ran in it");
}, 120_000);

it.concurrent("lets a bot turn a clearing rule on, and Undo turns it off again", async () => {
  const desk = await bots.bot(server, "Tidier"), rules = async () => (await bots.api(server, "GET", "config")).body.worktrees;
  bots.script(desk, { key: "tidy-go", match: ["TIDY-GO"], steps: [{ tool: "tako_action", arguments: { action: "config.set-worktree-clearing", input: { worktrees: { archivedDays: 9 } } } }], reply: "Done." });
  await bots.say(desk, "TIDY-GO");
  await soon(async () => (await rules()).archivedDays).toEqual(9);
  await bots.settled(desk);
  const card = (await bots.messages(server, desk.threadId)).find((message) => message.card?.settingsChange)?.card;
  expect((await bots.api(server, "POST", `threads/${desk.threadId}/undo`, { requestId: card?.requestId })).status).toBe(200);
  expect((await rules()).archivedDays).toBe(null);
}, 120_000);

it.concurrent("makes new worktrees in the folder chosen for the computer and refuses one inside a project", async () => {
  const well = repository("well"), chosen = bots.gate("fast-disk");
  mkdirSync(join(well, "inside"));
  expect((await bots.api(server, "PATCH", "config", { worktrees: { folder: join(well, "inside") } })).status).toBe(400);
  expect((await bots.api(server, "PATCH", "config", { worktrees: { folder: join(well, "never", "made") } })).status).toBe(400);
  expect(existsSync(join(well, "never"))).toBe(false);
  const { status, body } = await bots.api(server, "PATCH", "config", { worktrees: { folder: chosen, quietDays: 7 } });
  expect([status, body.worktrees.folder, body.worktrees.quietDays]).toEqual([200, chosen, 7]);
  const back = await bots.api(server, "PATCH", "config", { worktrees: { folder: null, quietDays: null } });
  expect([back.body.worktrees.folder, back.body.worktrees.quietDays]).toEqual([null, null]);
}, 120_000);
