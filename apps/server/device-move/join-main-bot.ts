import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

import { ATTACHMENTS_DIR } from "../attachments.ts";
import { realFolders } from "../cloud-send-files.ts";
import { addsOnlyDatedEntriesWithinBudget, adoptLibrary, memoryFiles, mergeMemoryText } from "../cloud-send-memory.ts";
import { WATCH_NAME, watchAsMade } from "../host/default-watch.ts";
import { adoptMemoryJournal, recordMemoryChange, type MemoryJournalEntry } from "../memory-journal.ts";
import { botScope, inLibraryTransaction } from "../memory-library.ts";
import { MEMORY_INDEX, parseMemoryPath, readMemoryDoc, resolveMemoryPath, writeMemoryDoc, type MemoryWriteResult } from "../memory-store.ts";
import type { Routine, RoutineManager } from "../routines.ts";
import { MEMORY_FILE_MAX_BYTES, readMemoryFile, workspaceDir } from "../workspace.ts";
import type { MainBotParcel } from "./main-bot-parcel.ts";
import type { SelfApi } from "./self-api.ts";

type MemoryFile = MainBotParcel["memory"]["files"][number];

export const OWN_FILES = "Files";

export function unusedFolder(botId: string, device: string): string {
  const name = `From ${device.replace(/[^\p{L}\p{N}_-]+/gu, " ").trim() || "another device"}`;
  for (let nth = 1; ; nth++) {
    const folder = nth === 1 ? name : `${name} ${nth}`;
    if (!existsSync(join(workspaceDir(botId), folder))) return folder;
  }
}

function placedBeside(held: readonly MemoryFile[], { path, text }: MemoryFile, folder: string): string {
  const theirs = held.find((file) => file.path === path)?.text ?? "";
  if (!theirs.trim() || addsOnlyDatedEntriesWithinBudget(theirs, text)) return path;
  return `memory/${folder} ${path.replace(/^memory\//u, "").replaceAll("/", " ")}`;
}

function notesOnlyIn(files: string, joined: readonly MemoryFile[]): string[] {
  const memory = join(files, "memory");
  if (!existsSync(memory)) return [];
  const known = new Set(joined.map(({ path }) => path));
  return readdirSync(memory, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => relative(files, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .filter((path) => path.endsWith(".md") && !known.has(path) && readFileSync(join(files, path), "utf8").trim());
}

function writeAllOrNone(botId: string, library: MainBotParcel["memory"]["library"], files: ReadonlyMap<string, string>): MemoryWriteResult[] {
  const written: MemoryWriteResult[] = [];
  try {
    inLibraryTransaction(() => {
      adoptLibrary(botScope(botId), library);
      for (const [path, text] of files) written.push(writeMemoryDoc(botId, path, text));
    });
  } catch (error) {
    for (const { path, before } of written) {
      const file = resolveMemoryPath(botId, path);
      if (before === null) rmSync(file, { force: true });
      else writeFileSync(file, before);
    }
    throw error;
  }
  return written;
}

export async function joinMemory(botId: string, folder: string, { files, journal, library }: MainBotParcel["memory"]): Promise<string[]> {
  const held = memoryFiles(botId);
  const next = new Map<string, string>();
  const left = notesOnlyIn(join(workspaceDir(botId), folder, OWN_FILES), files);
  for (const file of files) {
    try {
      const path = placedBeside(held, file, folder);
      parseMemoryPath(path);
      const current = next.get(path) ?? (path === MEMORY_INDEX ? readMemoryFile(botId).text : readMemoryDoc(botId, path).text);
      const merged = mergeMemoryText(current, file.text);
      if (Buffer.byteLength(merged) > MEMORY_FILE_MAX_BYTES) throw new Error("too long");
      if (merged !== current) next.set(path, merged);
    } catch { left.push(file.path); }
  }
  for (const { path, before, after } of writeAllOrNone(botId, library, next)) recordMemoryChange(botId, { path, actor: "import", via: "move", before, after });
  await adoptMemoryJournal(botId, journal as MemoryJournalEntry[]);
  return left.sort();
}

export async function takeInMainBot(deps: { dataDir: string; routines: Pick<RoutineManager, "listRoutines">; self: SelfApi; staged(upload: string): string; taken(routineId: string): void },
  { bot, into, folder, parcel }: { bot: string; into: string; folder: string; parcel: MainBotParcel }): Promise<void> {
  const call = async (method: string, route: string, body?: unknown) => {
    const response = await deps.self.fetch(method, route, body === undefined ? undefined : { data: JSON.stringify(body), type: "application/json" });
    const answer = await response.json() as any;
    if (!response.ok) throw new Error(answer.error ?? `${route} answered ${response.status}.`);
  };
  const place = async (path: string, put: (full: string) => void) => {
    if (!await realFolders(deps.dataDir, path)) throw new Error(`${dirname(path)} is not a folder.`);
    put(join(deps.dataDir, path));
  };
  for (const { name, text } of parcel.written) await place(`workspaces/${into}/${folder}/${name}`, (full) => writeFileSync(full, text, { mode: 0o600 }));
  for (const { name, upload } of parcel.attachments) if (!existsSync(join(ATTACHMENTS_DIR, name))) await place(`attachments/${name}`, (full) => renameSync(deps.staged(upload), full));

  const before = deps.routines.listRoutines();
  const watched = before.some((routine) => routine.botId === into && routine.name === WATCH_NAME);
  for (const { id, record, runs } of parcel.automations) {
    if (watched && watchAsMade({ ...record, enabled: parcel.on.includes(`routine:${id}`) } as unknown as Routine)) continue;
    const moved = JSON.parse(JSON.stringify({ record, runs }).replaceAll(`workspaces/${bot}/`, `workspaces/${into}/${folder}/${OWN_FILES}/`)) as Pick<typeof parcel.automations[number], "record" | "runs">;
    const { sourceThreadId: _source, resultsThreadId: _results, ...routine } = moved.record;
    if (!before.some((routine) => routine.id === id)) deps.taken(id);
    await call("PUT", "/api/cloud-send/kind", { v: 1, key: `routine:${id}`, dataDir: parcel.dataDir, record: { ...routine, botId: into }, runs: moved.runs.map((run) => ({ ...run, botId: into })) });
  }
}
