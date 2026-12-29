import { execFile } from "node:child_process";
import { cpSync, realpathSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { promisify } from "node:util";

import { renameWithRetry } from "../atomic.ts";
import { augmentedPath } from "../env-path.ts";
import { cloneUrlOf, repoAddress } from "./repo-address.ts";

const run = promisify(execFile);
const QUESTION_MS = 10_000;

export interface FolderFacts {
  root: string;
  git: boolean;
  address?: string;
  cloneUrl?: string;
}

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await run("git", ["-C", cwd, ...args], { windowsHide: true, timeout: QUESTION_MS, env: { ...process.env, PATH: augmentedPath(), GIT_TERMINAL_PROMPT: "0" } });
  return stdout.trim();
}

export const realFolder = (path: string): string => {
  try { return realpathSync.native(path); } catch { return resolve(path); }
};

export const fromHome = (path: string): string => path.replace(/^~(?=$|[\\/])/u, () => homedir());

export const samePath = (a: string, b: string): boolean => relative(a, b) === "";

export function isInside(child: string, parent: string): boolean {
  const steps = relative(parent, child);
  return steps === "" || (!steps.startsWith("..") && !isAbsolute(steps));
}

async function mainCheckout(folder: string): Promise<string | undefined> {
  try {
    const [shared, top] = (await git(folder, ["rev-parse", "--git-common-dir", "--show-toplevel"])).split(/\r?\n/u);
    const sharedDir = resolve(folder, shared!);
    return realFolder(basename(sharedDir) === ".git" ? dirname(sharedDir) : top!);
  } catch {
    return undefined;
  }
}

async function remoteUrl(root: string): Promise<string | undefined> {
  const lines = await git(root, ["config", "--get-regexp", "^remote\\..*\\.url$"]).catch(() => "");
  const remotes = lines.split(/\r?\n/u).flatMap((line) => {
    const [, name, url] = /^remote\.(.+)\.url (.+)$/u.exec(line) ?? [];
    return name && url && repoAddress(url) ? [{ name, url }] : [];
  });
  return (["upstream", "origin"].map((name) => remotes.find((remote) => remote.name === name)).find(Boolean)
    ?? remotes.sort((a, b) => a.name.localeCompare(b.name))[0])?.url;
}

export async function folderFacts(path: string): Promise<FolderFacts> {
  const folder = realFolder(path), root = await mainCheckout(folder);
  const onlyInDotfiles = root !== undefined && samePath(root, realFolder(homedir())) && !samePath(root, folder);
  if (!root || onlyInDotfiles) return { root: folder, git: false };
  const url = await remoteUrl(root);
  return { root, git: true, ...(url ? { address: repoAddress(url), cloneUrl: cloneUrlOf(url) } : {}) };
}

export function moveFolder(from: string, to: string): void {
  try { renameWithRetry(from, to); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    cpSync(from, to, { recursive: true, verbatimSymlinks: true });
    rmSync(from, { recursive: true, force: true });
  }
}
