import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const SET_ASIDE = "set-aside-bots";

export const asideFolder = (dataDir: string, name: string): string => join(dataDir, SET_ASIDE, name);

export function writeAside(dataDir: string, name: string, records: Record<string, unknown>): void {
  const folder = asideFolder(dataDir, name);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  for (const [file, record] of Object.entries(records)) writeFileSync(join(folder, `${file}.json`), JSON.stringify(record, null, 2), { mode: 0o600 });
}

export function setFoldersAside(dataDir: string, name: string, folders: readonly string[]): void {
  for (const own of folders) {
    const from = join(dataDir, own);
    if (!existsSync(from)) continue;
    const to = join(asideFolder(dataDir, name), own);
    mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
    try { renameSync(from, to); } catch { cpSync(from, to, { recursive: true, verbatimSymlinks: true }); }
  }
}

export const removeAside = (dataDir: string, name: string): void => rmSync(asideFolder(dataDir, name), { recursive: true, force: true });
