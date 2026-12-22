import { createReadStream, existsSync, readdirSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { z } from "zod";

import { BOT_PARTS } from "../../desktop/cloud-send-parts.mjs";
import { MOVE_BOT_FIELDS } from "../cloud-send-kinds.ts";
import { exportBotLedger, type BotLedger } from "../tracked-task-move.ts";
import type { BotRecord } from "../store.ts";
import type { Routine } from "../routines.ts";
import { omittedFromWorkspaceBackup } from "../workspace-backup.ts";
import { validRelative } from "../workspace-backup-paths.ts";
import { ATTACHMENTS_DIR } from "../attachments.ts";
import { workspaceDir } from "../workspace.ts";
import { parcelSchema, type Parcels } from "./parcel.ts";
import type { SelfApi } from "./self-api.ts";
import { hasOwnSettings } from "./stays-behind.ts";

const upload = z.string().regex(/^[\w-]{1,64}$/u);
const row = z.record(z.string(), z.unknown());

export const mainBotParcelSchema = parcelSchema.pick({ routines: true, waits: true }).extend({
  dataDir: z.string(),
  automations: z.array(z.object({ id: z.string(), record: row, runs: z.array(row) })),
  memory: z.object({ files: z.array(z.object({ path: z.string(), text: z.string() })), journal: z.array(z.unknown()), library: z.array(z.unknown()) }),
  files: z.array(z.object({ path: z.string().refine(validRelative), upload })),
  attachments: z.array(z.object({ name: z.string().regex(/^[\w-][\w.-]*$/u), upload })),
});
export type MainBotParcel = z.infer<typeof mainBotParcelSchema>;

export const OWN_FILES = "Files";
const MOST_RUNS = 2_000;
const CARRIED_AS_MEMORY = /^(?:MEMORY\.md$|memory\/[^/]+\.md$|memory\/log\/[^/]+\.md$)/u;
const MADE_FOR_ENGINES = /^\.(?:claude|agents|grok)\//u;

const nameEverySystemTakes = (path: string) => path.split("/").map((part) => (validRelative(part) ? part : `_${part.replace(/[\\\0:]/gu, "-")}_`)).join("/");

function ownFiles(botId: string): Array<{ path: string; from: string }> {
  const root = workspaceDir(botId);
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).flatMap((entry) => {
    const from = join(entry.parentPath, entry.name);
    const path = relative(root, from).split(sep).join("/");
    const left = CARRIED_AS_MEMORY.test(path) || MADE_FOR_ENGINES.test(path) || path.split("/").includes("node_modules") || omittedFromWorkspaceBackup(`workspaces/${botId}/${path}`);
    return left ? [] : [{ path: `${OWN_FILES}/${nameEverySystemTakes(path)}`, from }];
  });
}

function tasksText({ tasks, links }: BotLedger): string {
  return tasks.map((task) => [`## ${task.key} ${task.title}`, `Status: ${task.status}`, task.body, ...links.filter((link) => link.key === task.key).map((link) => link.url)].filter(Boolean).join("\n\n")).join("\n\n");
}

const SETTINGS = [...new Set([...Object.values(BOT_PARTS).flat(), ...MOVE_BOT_FIELDS])].filter((name) => name !== "soul");

export async function stageMainBot(deps: {
  bot: BotRecord;
  to: string;
  dataDir: string;
  routines: readonly Routine[];
  parcels: Pick<Parcels, "pack">;
  self: SelfApi;
  stage(upload: string, data: Buffer | AsyncIterable<Buffer>): Promise<void>;
}): Promise<MainBotParcel> {
  const { bot, self, stage } = deps;
  const read = async (route: string): Promise<any> => {
    const response = await self.fetch("GET", route);
    if (!response.ok) throw new Error(`${bot.name}'s own data could not be read (${response.status}).`);
    return await response.json();
  };
  const packed = deps.parcels.pack(bot.id, deps.to);
  const automations: MainBotParcel["automations"] = [];
  for (const { id } of deps.routines) {
    const { record, runs } = await read(`/api/cloud-send/kind?key=routine:${id}`);
    automations.push({ id, record, runs: runs.sort((a: { createdAt: number }, b: { createdAt: number }) => b.createdAt - a.createdAt).slice(0, MOST_RUNS) });
  }
  const { files: memoryFiles, journal, library } = await read(`/api/cloud-send/memory?bot=${bot.id}`);

  let sent = 0;
  const staged = async (data: Buffer | AsyncIterable<Buffer>) => {
    const name = `file-${sent++}`;
    await stage(name, data);
    return name;
  };
  const files: MainBotParcel["files"] = [];
  const ledger = exportBotLedger(bot.id);
  const settings = { ...Object.fromEntries(SETTINGS.map((name) => [name, bot[name as keyof BotRecord]])), spendingCapUsd: packed.cap.usd ?? undefined, appAccounts: packed.accounts };
  for (const [path, text] of [["Instructions.md", bot.soul], ["Tasks.md", ledger && tasksText(ledger)], ["Settings.json", hasOwnSettings(bot, packed.cap.usd) && JSON.stringify(settings, null, 2)]] as const) {
    if (text) files.push({ path, upload: await staged(Buffer.from(text)) });
  }
  for (const { path, from } of ownFiles(bot.id)) files.push({ path, upload: await staged(createReadStream(from)) });
  const attachments: MainBotParcel["attachments"] = [];
  const attached = new Set(deps.routines.flatMap((routine) => routine.attachments ?? []).filter(({ path }) => path === join(ATTACHMENTS_DIR, basename(path))).map(({ path }) => path));
  for (const path of attached) attachments.push({ name: basename(path), upload: await staged(createReadStream(path)) });
  return { dataDir: deps.dataDir, routines: packed.routines, waits: packed.waits, automations, memory: { files: memoryFiles, journal, library }, files, attachments };
}
