import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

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
    const to = join(target, own);
    if (!existsSync(from) || existsSync(to)) continue;
    mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
    try { renameSync(from, to); } catch {
      const unfinished = `${to}.part`;
      rmSync(unfinished, { recursive: true, force: true });
      cpSync(from, unfinished, { recursive: true, verbatimSymlinks: true });
      renameSync(unfinished, to);
    }
  }
}

export const setFoldersAside = (dataDir: string, name: string, folders: readonly string[]): void => moveFolders(dataDir, asideFolder(dataDir, name), folders);

export function putFoldersBack(dataDir: string, name: string, folders: readonly string[]): void {
  moveFolders(asideFolder(dataDir, name), dataDir, folders);
  removeAside(dataDir, name);
}

const removeAside = (dataDir: string, name: string): void => rmSync(asideFolder(dataDir, name), { recursive: true, force: true });

export const asideNotNeeded = (dataDir: string, name: string): void => writeAside(dataDir, name, { [NOT_NEEDED_SINCE]: Date.now() });

function notNeededSince(dataDir: string, name: string): number | null {
  const marker = join(asideFolder(dataDir, name), `${NOT_NEEDED_SINCE}.json`);
  return existsSync(marker) ? z.number().positive().parse(JSON.parse(readFileSync(marker, "utf8"))) : null;
}

function orLater(what: string, work: () => void): void {
  try { work(); } catch (error) { console.warn(`device move: ${what} could not be cleaned up yet: ${String(error)}`); }
}

export const removeOldAsides = (dataDir: string): void => orLater("old copies", () => {
  for (const name of existsSync(join(dataDir, SET_ASIDE)) ? readdirSync(join(dataDir, SET_ASIDE)) : []) {
    orLater(`the old copy "${name}"`, () => {
      const since = notNeededSince(dataDir, name);
      if (since !== null && Date.now() - since > KEPT_MS) removeAside(dataDir, name);
    });
  }
});
