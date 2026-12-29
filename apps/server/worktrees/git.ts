import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, resolve } from "node:path";

import { augmentedPath } from "../env-path.ts";
import { execCli } from "../procs.ts";

export const LONG_GIT_MS = 10 * 60_000;

export interface GitOptions { timeoutMs?: number; env?: NodeJS.ProcessEnv }

export function output(program: "git" | "gh", args: string[], { cwd, timeoutMs, env }: { cwd: string; timeoutMs: number; env: NodeJS.ProcessEnv }): Promise<string> {
  return new Promise((done, failed) => execCli(program, args, {
    cwd, timeout: timeoutMs, maxBuffer: 512 * 1024 * 1024, env: { ...process.env, PATH: augmentedPath(), LC_ALL: "C", ...env },
  }, (error, stdout, stderr) => error ? failed(Object.assign(error, { stderr })) : done(stdout.replace(/\r?\n$/, ""))));
}

export const git = (cwd: string, args: readonly string[], { timeoutMs = 60_000, env }: GitOptions = {}): Promise<string> =>
  output("git", ["-C", cwd, ...args], { cwd: tmpdir(), timeoutMs, env: { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_OPTIONAL_LOCKS: "0", ...env } });

export async function gitAgrees(cwd: string, args: readonly string[], options?: GitOptions): Promise<boolean> {
  try {
    await git(cwd, args, options);
    return true;
  } catch (error) {
    if ((error as { code?: unknown }).code === 1) return false;
    throw error;
  }
}

export const gitProblem = (error: unknown): string =>
  String((error as { stderr?: string }).stderr || (error as Error).message).trim().slice(0, 400);

export async function commitAt(cwd: string, name: string): Promise<string | undefined> {
  try { return await git(cwd, ["rev-parse", "--verify", "--quiet", `${name}^{commit}`]); } catch { return undefined; }
}

export async function mainCheckout(folder: string): Promise<string> {
  const common = resolve(folder, await git(folder, ["rev-parse", "--git-common-dir"]));
  return basename(common) === ".git" ? dirname(common) : common;
}

export async function adminFolder(root: string): Promise<string | undefined> {
  const pointer = await readFile(resolve(root, ".git"), "utf8").catch(() => "");
  const target = /^gitdir: (.+)/.exec(pointer)?.[1]?.trim();
  return target ? resolve(root, target) : undefined;
}
