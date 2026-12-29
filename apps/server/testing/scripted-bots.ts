import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { expect, vi } from "vite-plus/test";

import type { WireBot, WireMessage, WireTask } from "../../../packages/shared/wire.ts";
import { writeFileAtomic } from "../atomic.ts";
import { launchLinkedServers, type LinkedServer } from "./linked-servers.ts";

export type ScriptEntry = { key: string; match: string[]; repeat?: boolean; [field: string]: unknown };
export type ScriptedTurn = { botId: string; threadId: string; planKey?: string; unplanned?: boolean; system?: string; prompt?: unknown; reads?: string[]; permissionMode?: string; evidence?: Array<{ step?: object; response: { error?: unknown; result?: { content?: Array<{ text?: string }> } } }> };
export function soon<T>(read: () => T | Promise<T>) {
  const { stack } = new Error();
  return {
    toEqual: (wanted: unknown) => vi.waitFor(async () => { expect(await read()).toEqual(wanted); }, { timeout: 60_000, interval: 50 })
      .catch((error: Error) => { throw Object.assign(error, { stack: stack!.replace("Error", error.message) }); }),
  };
}
export type ScriptedBot = { id: string; threadId: string; server: LinkedServer };

const foldersOnWindows = (...programs: string[]) => programs.map((program) => dirname(execFileSync("where.exe", [program], { encoding: "utf8" }).split(/\r?\n/)[0]!)).join(delimiter);

function folderWithGit(scratch: string): string {
  const folder = join(scratch, "bin");
  mkdirSync(folder);
  symlinkSync(execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim(), join(folder, "git"));
  return folder;
}

export async function launchScriptedBots(hosts: string[], options: { wires?: boolean; env?: NodeJS.ProcessEnv; instances?: Record<string, unknown> } = {}) {
  const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), "tako-scripted-bots-")));
  const linked = await launchLinkedServers(hosts, { ...options, scripted: true, pathFirst: process.platform === "win32" ? foldersOnWindows("git.exe", "powershell.exe") : folderWithGit(scratch) });
  const scripts = new Map<string, ScriptEntry[]>();

  const api = async (server: LinkedServer, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => ({})) as any };
  };
  const readSoFar = new Map<string, { bytes: number; turns: ScriptedTurn[] }>();
  const turnsOn = ({ planPath }: LinkedServer): ScriptedTurn[] => {
    const file = `${planPath}.evidence.jsonl`;
    if (!existsSync(file)) return [];
    const known = readSoFar.get(file) ?? { bytes: 0, turns: [] }, added = readFileSync(file).subarray(known.bytes);
    const lines = added.subarray(0, added.lastIndexOf("\n") + 1);
    const read = { bytes: known.bytes + lines.length, turns: [...known.turns, ...lines.toString("utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as ScriptedTurn)] };
    readSoFar.set(file, read);
    return read.turns;
  };
  const turns = (server?: LinkedServer): ScriptedTurn[] => (server ? [server] : linked.servers).flatMap(turnsOn);
  const gate = (name: string) => join(scratch, name);
  const tasks = async (bot: ScriptedBot): Promise<WireTask[]> => ((await api(bot.server, "GET", "bots?messages=0")).body.bots as WireBot[]).find((one) => one.id === bot.id)!.tasks!;
  const messages = async (server: LinkedServer, threadId: string): Promise<WireMessage[]> => (await api(server, "GET", `threads/${threadId}/messages?limit=100`)).body.messages;

  return {
    servers: linked.servers,
    wires: linked.wires,
    api,
    turns,
    tasks,
    messages,
    gate,
    open: (name: string) => writeFileSync(gate(name), ""),
    reached: (name: string) => soon(() => existsSync(gate(name))).toEqual(true),
    ran: (key: string) => turns().filter((turn) => turn.planKey === key).length,
    told: (key: string) => (turns().findLast((turn) => turn.planKey === key)?.evidence ?? []).filter((row) => row.step).map(({ response }) => (response.result?.content ?? []).map((part) => part.text ?? "").join("\n") || JSON.stringify(response.error)),
    levels: (...keys: string[]) => keys.map((key) => turns().find((turn) => turn.planKey === key)?.permissionMode),
    prompt: (key: string) => JSON.stringify(turns().findLast((turn) => turn.planKey === key)?.prompt),
    answers: (bot: ScriptedBot) => turns().filter((turn) => turn.botId === bot.id).flatMap((turn) => turn.reads ?? [])
      .flatMap((read) => /What @[^:]+ said: (".*")/.exec(read)?.slice(1).map((words) => JSON.parse(words) as string) ?? []),
    unplanned: (...asked: ScriptedBot[]) => turns().filter((turn) => turn.unplanned && asked.some((bot) => bot.id === turn.botId)).map((turn) => JSON.stringify(turn.prompt).slice(0, 600)),
    async bot(server: LinkedServer, name: string): Promise<ScriptedBot> {
      const { bot } = (await api(server, "POST", "bots", { name })).body;
      return { id: bot.id, threadId: bot.threadId, server };
    },
    script(bot: ScriptedBot, ...entries: ScriptEntry[]): void {
      scripts.set(bot.id, [...scripts.get(bot.id) ?? [], ...entries]);
      const plan = JSON.stringify(Object.fromEntries([...scripts].map(([id, script]) => [id, { script }])));
      for (const { planPath } of linked.servers) writeFileAtomic(planPath, plan);
    },
    say: async (bot: ScriptedBot, text: string) => expect((await api(bot.server, "POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text })).status).toBe(202),
    async fireWebhook(bot: ScriptedBot, prompt: string): Promise<void> {
      const { credential } = (await api(bot.server, "POST", "webhooks", { name: "Orders", prompt, botId: bot.id })).body;
      expect((await fetch(credential.url, { method: "POST", headers: { authorization: `Bearer ${credential.secret}`, "content-type": "application/json" }, body: JSON.stringify({ text: "one table" }) })).status).toBe(202);
    },
    settled: async (bot: ScriptedBot) => soon(async () => (await tasks(bot)).some((task) => task.busy || task.waitingForTeammates)).toEqual(false),
    settledThread: async (bot: ScriptedBot, threadId: string) => soon(async () => Boolean((await tasks(bot)).find((task) => task.threadId === threadId)?.busy)).toEqual(false),
    half: async (bot: ScriptedBot, other: ScriptedBot) => (await tasks(bot)).filter((task) => task.openedBy?.kind === "pair" && task.openedBy.botId === other.id),
    file(bot: ScriptedBot, name: string, content: string): string {
      const folder = join(bot.server.dataDir, "workspaces", bot.id), path = join(folder, name);
      mkdirSync(folder, { recursive: true });
      writeFileSync(path, content);
      return path;
    },
    copies: (told: string) => Object.fromEntries((told.match(/\/[^"\\\n]*\/from-bots\/[^"\\\n]+/g) ?? []).map((path) => [path, readFileSync(path, "utf8")])),
    jobLines: async (bot: ScriptedBot) => (await messages(bot.server, bot.threadId)).flatMap((message) => message.botJob ?? []),
    async close(): Promise<void> {
      await linked.close();
      rmSync(scratch, { recursive: true, force: true });
    },
  };
}

export type ScriptedBots = Awaited<ReturnType<typeof launchScriptedBots>>;
