import { randomBytes } from "node:crypto";
import * as plainFs from "node:fs";
import { readdir, readFile, realpath, rename, rmdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

import { renameWithRetry } from "../atomic.ts";
import { adminFolder } from "./git.ts";

const { existsSync } = plainFs;
const queues = new Map<string, Promise<unknown>>();

export function withFolder<T>(root: string, work: () => Promise<T>): Promise<T> {
  const mine = (queues.get(root) ?? Promise.resolve()).then(work, work);
  const settled = mine.catch(() => {}).finally(() => { if (queues.get(root) === settled) queues.delete(root); });
  queues.set(root, settled);
  return mine;
}

export const OURS = "tako-made";

export async function madeByTako(root: string): Promise<string | undefined> {
  const admin = await adminFolder(root);
  if (!admin || !existsSync(join(admin, OURS))) return undefined;
  const owner = resolve(admin, dirname((await readFile(join(admin, "gitdir"), "utf8")).trim()));
  const [theirs, here] = await Promise.all([realpath(owner).catch(() => owner), realpath(root)]);
  return theirs === here ? admin : undefined;
}

const CHECKING = ".tako-checking";
const CLEARED = ".tako-cleared-";
const token = () => randomBytes(4).toString("hex");

export const checkingAt = (root: string): string => `${root}${CHECKING}`;
export const clearedAt = (root: string): string => `${root}${CLEARED}${token()}`;

export async function setAside(root: string): Promise<void> {
  if (!existsSync(root)) return;
  await ((await readdir(root)).length ? rename(root, `${root}.found-${token()}`) : rmdir(root));
}

export async function putBack(root: string): Promise<void> {
  if (!existsSync(checkingAt(root))) return;
  await setAside(root);
  renameWithRetry(checkingAt(root), root);
}

export async function finishStopped(parent: string): Promise<void> {
  for (const name of await readdir(parent).catch(() => [])) {
    const root = join(parent, basename(name, CHECKING));
    if (name.endsWith(CHECKING)) await withFolder(root, () => putBack(root));
    else if (name.includes(CLEARED)) await deleteTree(join(parent, name)).catch(() => {});
  }
}

const files = ((process.getBuiltinModule("original-fs") as typeof plainFs | undefined) ?? plainFs).promises;
const DELETED_AT_ONCE = 32;

export async function deleteTree(folder: string): Promise<void> {
  try {
    await emptyFolder(folder);
  } catch {
    await files.rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function emptyFolder(folder: string): Promise<void> {
  if (process.platform !== "win32") await files.chmod(folder, 0o700);
  const entries = await files.readdir(folder, { withFileTypes: true });
  const [folders, others] = [entries.filter((entry) => entry.isDirectory()), entries.filter((entry) => !entry.isDirectory())];
  for (let from = 0; from < others.length; from += DELETED_AT_ONCE) await Promise.all(others.slice(from, from + DELETED_AT_ONCE).map(({ name }) => files.unlink(join(folder, name))));
  for (const { name } of folders) await emptyFolder(join(folder, name));
  await files.rmdir(folder);
}
