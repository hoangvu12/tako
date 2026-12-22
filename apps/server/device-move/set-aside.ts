import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const SET_ASIDE = "set-aside-bots";
const NOT_NEEDED_SINCE = "not-needed-since";
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

export const asideFolder = (dataDir: string, name: string): string => join(dataDir, SET_ASIDE, name);

export const asideName = (bot: string): string => `${bot.replace(/[^\p{L}\p{N} _-]/gu, "-").slice(0, 60)} ${randomUUID().slice(0, 8)}`;

export function writeAside(dataDir: string, name: string, records: Record<string, unknown>): void {
  const folder = asideFolder(dataDir, name);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  for (const [file, record] of Object.entries(records)) writeFileSync(join(folder, `${file}.json`), JSON.stringify(record, null, 2), { mode: 0o600 });
}

function moveFolders(source: string, target: string, folders: readonly string[]): void {
  for (const own of folders) {
    const from = join(source, own);
    if (!existsSync(from)) continue;
    const to = join(target, own);
    mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
    try { renameSync(from, to); } catch { cpSync(from, to, { recursive: true, verbatimSymlinks: true }); }
  }
}

export const setFoldersAside = (dataDir: string, name: string, folders: readonly string[]): void => moveFolders(dataDir, asideFolder(dataDir, name), folders);

export function putFoldersBack(dataDir: string, name: string, folders: readonly string[]): void {
  moveFolders(asideFolder(dataDir, name), dataDir, folders);
  removeAside(dataDir, name);
}

const removeAside = (dataDir: string, name: string): void => rmSync(asideFolder(dataDir, name), { recursive: true, force: true });

export const asideNotNeeded = (dataDir: string, name: string): void => writeAside(dataDir, name, { [NOT_NEEDED_SINCE]: Date.now() });

export function removeOldAsides(dataDir: string): void {
  for (const name of existsSync(join(dataDir, SET_ASIDE)) ? readdirSync(join(dataDir, SET_ASIDE)) : []) {
    const since = join(asideFolder(dataDir, name), `${NOT_NEEDED_SINCE}.json`);
    if (existsSync(since) && Date.now() - Number(readFileSync(since, "utf8")) > KEPT_MS) removeAside(dataDir, name);
  }
}
