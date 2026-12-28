import { createReadStream } from "node:fs";
import { basename, join } from "node:path";
import { z } from "zod";

import { BOT_PARTS } from "../../desktop/cloud-send-parts.mjs";
import { carriedFactSchema } from "../../../packages/shared/memory-library.ts";
import { MOVE_BOT_FIELDS } from "../cloud-send-kinds.ts";
import { exportBotLedger, type BotLedger } from "../tracked-task-move.ts";
import type { BotRecord } from "../store.ts";
import type { Routine } from "../routines.ts";
import { ATTACHMENTS_DIR } from "../attachments.ts";
import { botFolder } from "../bot-folder.ts";
import { createJobStore, JOB } from "../control/jobs/job-store.ts";
import { parcelSchema, type Parcels } from "./parcel.ts";
import type { SelfApi } from "./self-api.ts";
import { hasOwnSettings } from "./stays-behind.ts";

const upload = z.string().regex(/^[\w-]{1,64}$/u);
const row = z.record(z.string(), z.unknown());

export const mainBotParcelSchema = parcelSchema.pick({ routines: true, waits: true, skills: true, toDo: true }).extend({
  dataDir: z.string(),
  knownJobs: z.array(JOB),
  on: z.array(z.string()),
  automations: z.array(z.object({ id: z.string(), record: row, runs: z.array(row) })),
  memory: z.object({ files: z.array(z.object({ path: z.string(), text: z.string() })), journal: z.array(z.unknown()), library: z.array(carriedFactSchema) }),
  written: z.array(z.object({ name: z.enum(["Instructions.md", "Tasks.md", "Settings.json"]), text: z.string() })),
  attachments: z.array(z.object({ name: z.string().regex(/^[\w-][\w.-]*$/u), upload })),
});
export type MainBotParcel = z.infer<typeof mainBotParcelSchema>;

const MOST_RUNS = 2_000;

function tasksText({ tasks, links }: BotLedger): string {
  return tasks.map((task) => [`## ${task.key} ${task.title}`, `Status: ${task.status}`, task.body, ...links.filter((link) => link.key === task.key).map((link) => link.url)].filter(Boolean).join("\n\n")).join("\n\n");
}

const SETTINGS = [...new Set([...Object.values(BOT_PARTS).flat(), ...MOVE_BOT_FIELDS, "limitMode", "threadsUse", "engineSkills", "readsOtherChats", "mascotFaceColor", "autoStartVps"])].filter((name) => name !== "soul");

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
  const packed = await deps.parcels.pack(bot.id, deps.to);
  const automations: MainBotParcel["automations"] = [];
  for (const { id } of deps.routines) {
    const { record, runs } = await read(`/api/cloud-send/kind?key=routine:${id}`);
    automations.push({ id, record, runs: runs.sort((a: { createdAt: number }, b: { createdAt: number }) => b.createdAt - a.createdAt).slice(0, MOST_RUNS) });
  }
  const { files: memoryFiles, journal, library } = await read(`/api/cloud-send/memory?bot=${bot.id}`);

  const ledger = exportBotLedger(bot.id);
  const settings = { ...Object.fromEntries(SETTINGS.map((name) => [name, bot[name as keyof BotRecord]])), spendingCapUsd: packed.cap.usd ?? undefined, appAccounts: packed.accounts };
  const written = ([["Instructions.md", bot.soul], ["Tasks.md", ledger && tasksText(ledger)], ["Settings.json", hasOwnSettings(bot, packed.cap.usd, packed.accounts) && JSON.stringify(settings, null, 2)]] as const).flatMap(([name, text]) => (text ? [{ name, text }] : []));
  const attachments: MainBotParcel["attachments"] = [];
  const attached = new Set(deps.routines.flatMap((routine) => routine.attachments ?? []).filter(({ path }) => path === join(ATTACHMENTS_DIR, basename(path))).map(({ path }) => path));
  for (const path of attached) {
    const upload = `attachment-${attachments.length}`;
    await stage(upload, createReadStream(path));
    attachments.push({ name: basename(path), upload });
  }
  return { dataDir: deps.dataDir, on: bot.movedTo?.held ?? [], routines: packed.routines, waits: packed.waits, skills: packed.skills, knownJobs: createJobStore(botFolder).list(bot.id), toDo: packed.toDo, automations, memory: { files: memoryFiles, journal, library }, written, attachments };
}
