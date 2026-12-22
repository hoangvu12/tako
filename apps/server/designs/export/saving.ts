import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ExportedFile } from "./exporter.ts";

export type ExportedFiles = AsyncIterable<ExportedFile> | Iterable<ExportedFile>;
export interface SavedScreen { name: string; w?: number; h?: number }

/** Null when it was no longer wanted before all of it was there. */
export async function saveIn(folder: string, files: ExportedFiles, isWanted: () => boolean, saved?: (screens: number) => void): Promise<SavedScreen[] | null> {
  const screens: SavedScreen[] = [];
  for await (const { name, bytes, screen } of files) {
    if (!isWanted()) return null;
    const path = join(folder, name);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(path, bytes, { mode: 0o600 });
    if (!screen) continue;
    screens.push({ name, ...screen });
    saved?.(screens.length);
  }
  return isWanted() ? screens : null;
}
