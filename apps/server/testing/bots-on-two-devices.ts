import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll } from "vite-plus/test";

import type { LinkedServer } from "./linked-servers.ts";
import { launchScriptedBots, type ScriptedBot, type ScriptedBots, soon } from "./scripted-bots.ts";

export let bots: ScriptedBots;
export let here: LinkedServer;
export let there: LinkedServer;

export const ask = (to: ScriptedBot, title: string, message: string) => ({ arguments: { bot_ids: [to.id], title, message } });
export const ended = { match: ["Read it with assignment_status"], repeat: true, reply: "Read it." };
export const states = async (bot: ScriptedBot) => Object.fromEntries((await bots.jobLines(bot)).map((line) => [line.title, line.state]));
export const start = (title: string, message: string, device?: string) => ({ tool: "start_thread", arguments: { title, message, ...(device ? { device } : {}) } });
export const jobId = async (bot: ScriptedBot, title: string) => (await bots.jobLines(bot)).find((line) => line.title === title)!.id;

export async function pair(name: string): Promise<[ScriptedBot, ScriptedBot]> {
  const desk = await bots.bot(here, `${name} Desk`), press = await bots.bot(there, `${name} Press`);
  const lists = async (server: LinkedServer, bot: ScriptedBot) => (await bots.api(server, "GET", "bots?messages=0")).body.bots.some((one: { id: string; deviceOffline?: boolean }) => one.id === bot.id && one.deviceOffline === false);
  await soon(async () => await lists(here, press) && await lists(there, desk)).toEqual(true);
  return [desk, press];
}

export const attach = (path: string) => ({ tool: "attach_file", arguments: { path } });
export function deleteAttachment(server: LinkedServer, content: string): void {
  const stored = join(server.dataDir, "attachments");
  rmSync(join(stored, readdirSync(stored).find((name) => readFileSync(join(stored, name), "utf8") === content)!));
}

export function botsOnTwoDevices(): void {
  beforeAll(async () => {
    bots = await launchScriptedBots(["desktop-d", "server-a"], { wires: true });
    [here, there] = bots.servers as [LinkedServer, LinkedServer];
  }, 120_000);

  afterEach(() => { for (const wire of bots.wires) wire.letEverythingThrough(); });

  afterAll(async () => { await bots?.close(); }, 60_000);
}
