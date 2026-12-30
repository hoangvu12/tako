import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { afterAll, beforeAll, expect, vi } from "vite-plus/test";

import type { LinkedServer } from "./linked-servers.ts";
import { launchScriptedBots, type ScriptedBot, type ScriptedBots, soon } from "./scripted-bots.ts";
import { alwaysAllowBotsOn } from "./your-computer.ts";

export let bots: ScriptedBots;
export let here: LinkedServer;
export let there: LinkedServer;

export const home = (server: LinkedServer) => `${server.dataDir}-home`;
export const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=Someone", "-c", "user.email=someone@example.com", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
export const commit = (cwd: string, name: string, text: string) => { writeFileSync(join(cwd, name), text); git(cwd, "add", name); git(cwd, "commit", "-qm", `Change ${name}`); return git(cwd, "rev-parse", "HEAD"); };
export const hosts = () => bots.gate("hosts");
export const reachesHost = (server: LinkedServer) => writeFileSync(join(home(server), ".gitconfig"), `[url "${hosts()}/"]\n\tinsteadOf = https://git.example.invalid/\n`);

export function repository(name: string): string {
  const folder = join(home(here), name);
  mkdirSync(folder, { recursive: true });
  git(folder, "init", "-q", "-b", "main");
  commit(folder, "app.txt", "one\n");
  return folder;
}
export function onHost(folder: string): string {
  const bare = join(hosts(), "acme", `${basename(folder)}.git`);
  mkdirSync(bare, { recursive: true });
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(folder, "push", "-q", bare, "main");
  git(folder, "remote", "add", "origin", `https://git.example.invalid/acme/${basename(folder)}.git`);
  return bare;
}

export async function startThere(bot: ScriptedBot, title: string, project: string, more: Record<string, unknown> = {}): Promise<string> {
  const key = title.toUpperCase();
  bots.script(bot,
    { key: `${key}-go`, match: [`${key}-GO`], steps: [{ tool: "start_thread", arguments: { title, message: `${key}-WORK: fix it`, project, device: "server-a", ...more } }], reply: "Started." },
    { key: `${key}-work`, match: [`${key}-WORK`], readyFile: bots.gate(`${key}-runs`), gateFile: bots.gate(key), reply: "Fixed." },
    { key: `${key}-back`, match: [`#${title} on server-a finished`], repeat: true, reply: "Thanks." });
  await bots.say(bot, `${key}-GO`);
  await soon(() => bots.ran(`${key}-go`)).toEqual(1);
  await bots.settledThread(bot, bot.threadId);
  return bots.told(`${key}-go`)[0]!;
}
export const threadIn = (told: string) => /thread id: ([\w-]+)/.exec(told)![1]!;
export const placeOf = async (server: LinkedServer, threadId: string) => {
  const list = (await bots.api(server, "GET", "bots?messages=0")).body.bots as Array<{ tasks: Array<{ threadId: string; project?: string; hostedOn?: string }> }>;
  return list.flatMap((bot) => bot.tasks).find((task) => task.threadId === threadId);
};
export const folderThere = (threadId: string) => (JSON.parse(readFileSync(join(there.dataDir, "remote-threads.json"), "utf8")) as { hosted: Array<{ threadId: string; task: { cwd?: string } }> }).hosted.find((one) => one.threadId === threadId)?.task.cwd;
export const projectsOn = async (server: LinkedServer) => (await bots.api(server, "GET", "projects")).body.projects as Array<{ id: string; name: string; setupCommand?: string; copies: Array<{ deviceId: string; path: string }> }>;
export const answersIn = async (bot: ScriptedBot, title: string) => (await bots.messages(here, bot.threadId)).filter((row) => row.role === "user" && row.text?.includes(`#${title} on server-a finished`)).map((row) => row.text!);
export async function finish(bot: ScriptedBot, title: string): Promise<string> {
  bots.open(title.toUpperCase());
  await vi.waitFor(async () => expect(await answersIn(bot, title)).toHaveLength(1), { timeout: 60_000, interval: 100 });
  return (await answersIn(bot, title))[0]!;
}

export function projectsOnTwoComputers(env?: NodeJS.ProcessEnv): void {
  beforeAll(async () => {
    process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
    bots = await launchScriptedBots(["desktop-d", "server-a"], { wires: true, env });
    [here, there] = bots.servers as [LinkedServer, LinkedServer];
    await alwaysAllowBotsOn(bots.servers);
    for (const server of bots.servers) mkdirSync(home(server), { recursive: true });
    reachesHost(here);
  }, 120_000);
  afterAll(async () => {
    delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
    await bots?.close();
  }, 60_000);
}
