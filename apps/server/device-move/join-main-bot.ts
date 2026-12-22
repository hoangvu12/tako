import { existsSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";

import { ATTACHMENTS_DIR } from "../attachments.ts";
import { realFolders } from "../cloud-send-files.ts";
import { addsOnlyDatedEntriesWithinBudget } from "../cloud-send-memory.ts";
import { WATCH_NAME, watchAsMade } from "../host/default-watch.ts";
import type { Routine, RoutineManager } from "../routines.ts";
import { workspaceDir } from "../workspace.ts";
import { OWN_FILES, type MainBotParcel } from "./main-bot-parcel.ts";
import type { SelfApi } from "./self-api.ts";

type MemoryFile = MainBotParcel["memory"]["files"][number];

export function unusedFolder(botId: string, device: string): string {
  const name = `From ${device.replace(/[^\p{L}\p{N}_-]+/gu, " ").trim() || "another device"}`;
  for (let nth = 1; ; nth++) {
    const folder = nth === 1 ? name : `${name} ${nth}`;
    if (!existsSync(join(workspaceDir(botId), folder))) return folder;
  }
}

function placedBeside(held: readonly MemoryFile[], { path, text }: MemoryFile, folder: string): MemoryFile {
  const theirs = held.find((file) => file.path === path)?.text ?? "";
  if (!theirs.trim() || addsOnlyDatedEntriesWithinBudget(theirs, text)) return { path, text };
  return { path: `memory/${folder} ${path.replace(/^memory\//u, "").replaceAll("/", " ")}`, text };
}

export async function takeInMainBot(deps: { dataDir: string; routines: Pick<RoutineManager, "listRoutines" | "remove">; self: SelfApi; staged(upload: string): string },
  { bot, into, folder, on, parcel }: { bot: string; into: string; folder: string; on: ReadonlySet<string>; parcel: MainBotParcel }): Promise<void> {
  const call = async (method: string, route: string, body?: unknown) => {
    const response = await deps.self.fetch(method, route, body === undefined ? undefined : { data: JSON.stringify(body), type: "application/json" });
    const answer = await response.json() as any;
    if (!response.ok) throw new Error(answer.error ?? `${route} answered ${response.status}.`);
    return answer;
  };
  const place = async (path: string, from: string) => {
    if (!existsSync(from)) return;
    if (!await realFolders(deps.dataDir, path)) throw new Error(`${dirname(path)} is not a folder.`);
    renameSync(from, join(deps.dataDir, path));
  };
  for (const { path, upload } of parcel.files) await place(`workspaces/${into}/${folder}/${path}`, deps.staged(upload));
  for (const { name, upload } of parcel.attachments) if (!existsSync(join(ATTACHMENTS_DIR, name))) await place(`attachments/${name}`, deps.staged(upload));

  const memory = `/api/cloud-send/memory?bot=${into}`;
  const held: MemoryFile[] = (await call("GET", memory)).files;
  const arriving = parcel.memory.files.map((file) => placedBeside(held, file, folder));
  const { failed } = await call("POST", "/api/cloud-send/memory", { v: 1, bot: into, ...parcel.memory, files: arriving });
  if (failed.length) throw new Error(`The memory of the main bot there could not be kept: ${failed.join(", ")}.`);

  const before = deps.routines.listRoutines();
  const watched = before.some((routine) => routine.botId === into && routine.name === WATCH_NAME);
  const taken: string[] = [];
  try {
    for (const { id, record, runs } of parcel.automations) {
      if (watched && watchAsMade({ ...record, enabled: on.has(`routine:${id}`) } as unknown as Routine)) continue;
      const moved = JSON.parse(JSON.stringify({ record, runs }).replaceAll(`workspaces/${bot}/`, `workspaces/${into}/${folder}/${OWN_FILES}/`)) as Pick<typeof parcel.automations[number], "record" | "runs">;
      const { sourceThreadId: _source, resultsThreadId: _results, ...routine } = moved.record;
      await call("PUT", "/api/cloud-send/kind", { v: 1, key: `routine:${id}`, dataDir: parcel.dataDir, record: { ...routine, botId: into }, runs: moved.runs.map((run) => ({ ...run, botId: into })) });
      if (!before.some((routine) => routine.id === id)) taken.push(id);
    }
  } catch (error) {
    for (const id of taken) deps.routines.remove(id);
    throw error;
  }
}
