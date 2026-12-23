import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, vi } from "vite-plus/test";

import type { ApprovalMode } from "../../../packages/shared/approval-mode.ts";
import type { WireBot, WireMessage, WireTask } from "../../../packages/shared/wire.ts";
import { launchLinkedServers, type LinkedServer } from "./linked-servers.ts";

/** What a bot does in the turn whose own text holds every `match` string: once, or with `repeat` every time. */
export type ScriptEntry = { key: string; match: string[]; repeat?: boolean; [field: string]: unknown };
export type ScriptedTurn = { botId: string; threadId: string; planKey?: string; unplanned?: boolean; prompt?: unknown; reads?: string[] };
/** `expect(...)` on what `read` gives once it is so, for tests that run at the same time. */
export function soon<T>(read: () => T | Promise<T>) {
  const { stack } = new Error();
  return {
    toEqual: (wanted: unknown) => vi.waitFor(async () => { expect(await read()).toEqual(wanted); }, { timeout: 20_000, interval: 50 })
      .catch((error: Error) => { throw Object.assign(error, { stack }); }),
  };
}
export type ScriptedBot = { id: string; threadId: string; server: LinkedServer };

/** Real servers whose bots do what the test wrote down for them, read back through the API as a person's app reads them. */
export async function launchScriptedBots(hosts: string[], options: { wires?: boolean } = {}) {
  const scratch = mkdtempSync(join(tmpdir(), "dusk-scripted-bots-"));
  const withGit = join(scratch, "bin");
  mkdirSync(withGit);
  symlinkSync(execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim(), join(withGit, "git"));
  const linked = await launchLinkedServers(hosts, { ...options, scripted: true, pathFirst: withGit });
  const scripts = new Map<string, ScriptEntry[]>();

  const api = async (server: LinkedServer, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => ({})) as any };
  };
  const turns = (server?: LinkedServer): ScriptedTurn[] => (server ? [server] : linked.servers).flatMap(({ planPath }) => (existsSync(`${planPath}.evidence.jsonl`)
    ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as ScriptedTurn) : []));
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
    prompt: (key: string) => JSON.stringify(turns().findLast((turn) => turn.planKey === key)?.prompt),
    /** What the answers were that `bot` read, in the order it read them. */
    answers: (bot: ScriptedBot) => turns().filter((turn) => turn.botId === bot.id).flatMap((turn) => turn.reads ?? [])
      .flatMap((read) => /What @[^:]+ said: (".*")/.exec(read)?.slice(1).map((words) => JSON.parse(words) as string) ?? []),
    unplanned: (...asked: ScriptedBot[]) => turns().filter((turn) => turn.unplanned && asked.some((bot) => bot.id === turn.botId)).map((turn) => JSON.stringify(turn.prompt).slice(0, 600)),
    async bot(server: LinkedServer, name: string, approvalMode?: ApprovalMode): Promise<ScriptedBot> {
      const { bot } = (await api(server, "POST", "bots", { name })).body;
      if (approvalMode) expect((await api(server, "PATCH", `bots/${bot.id}`, { approvalMode, applyToAllThreads: true })).status).toBe(200);
      return { id: bot.id, threadId: bot.threadId, server };
    },
    script(bot: ScriptedBot, ...entries: ScriptEntry[]): void {
      scripts.set(bot.id, [...scripts.get(bot.id) ?? [], ...entries]);
      const plan = JSON.stringify(Object.fromEntries([...scripts].map(([id, script]) => [id, { script }])));
      for (const { planPath } of linked.servers) writeFileSync(planPath, plan);
    },
    say: async (bot: ScriptedBot, text: string) => expect((await api(bot.server, "POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text })).status).toBe(202),
    settled: async (bot: ScriptedBot) => soon(async () => (await tasks(bot)).some((task) => task.busy || task.waitingForTeammates)).toEqual(false),
    /** The conversation `bot` has with `other`, as `bot`'s side of it. */
    half: async (bot: ScriptedBot, other: ScriptedBot) => (await tasks(bot)).filter((task) => task.openedBy?.kind === "pair" && task.openedBy.botId === other.id),
    /** A file in the bot's own folder. */
    file(bot: ScriptedBot, name: string, content: string): string {
      const folder = join(bot.server.dataDir, "workspaces", bot.id), path = join(folder, name);
      mkdirSync(folder, { recursive: true });
      writeFileSync(path, content);
      return path;
    },
    /** The files a bot was told came with a message, and what is in each. */
    copies: (told: string) => Object.fromEntries((told.match(/\/[^"\\\n]*\/from-bots\/[^"\\\n]+/g) ?? []).map((path) => [path, readFileSync(path, "utf8")])),
    /** The one line of each job in the chat of the bot that asked or was asked. */
    jobLines: async (bot: ScriptedBot) => (await messages(bot.server, bot.threadId)).flatMap((message) => message.botJob ?? []),
    async close(): Promise<void> {
      await linked.close();
      rmSync(scratch, { recursive: true, force: true });
    },
  };
}

export type ScriptedBots = Awaited<ReturnType<typeof launchScriptedBots>>;
