import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ExportedFile, Exported } from "./exporter.ts";

export type ExportedFiles = AsyncIterable<Exported> | Iterable<Exported>;
export interface SavedScreen { name: string; w?: number; h?: number; pages?: number; asPictures?: string[] }

export async function write(folder: string, { name, bytes }: ExportedFile): Promise<void> {
  const path = join(folder, name);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, bytes, { mode: 0o600 });
}

export async function saveIn(folder: string, files: ExportedFiles, isWanted: () => boolean, saved?: (screens: number) => void): Promise<SavedScreen[] | null> {
  const screens: SavedScreen[] = [];
  for await (const file of files) {
    if (!isWanted()) return null;
    if ("screensDone" in file) {
      saved?.(file.screensDone);
      continue;
    }
    await write(folder, file);
    if (!file.screen) continue;
    screens.push({ name: file.name, ...file.screen });
    saved?.(file.screen.pages ?? screens.length);
  }
  return isWanted() ? screens : null;
}
