import { existsSync } from "node:fs";
import { lstat, open, readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import type { KeepWith } from "../../../packages/shared/worktree-clearing.ts";
import { git } from "./git.ts";

export interface Checkout { root: string; admin: string; project: string; movedAside: boolean }

const HALF_DONE = ["rebase-merge", "rebase-apply", "MERGE_HEAD", "MERGE_AUTOSTASH", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer", "BISECT_LOG"];

const MADE_AGAIN = new Set([
  "node_modules", "bower_components", ".pnpm-store", ".yarn", "dist", "build", "target", "coverage", ".next", ".nuxt", ".svelte-kit", ".astro", ".turbo", ".parcel-cache", ".vite", ".cache",
  ".gradle", "DerivedData", "Pods", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".tox", ".venv", "venv",
]);
const LEFT_BY_PROGRAMS = /^(?:\.DS_Store|Thumbs\.db|desktop\.ini|\.eslintcache|.*\.(?:tsbuildinfo|pyc))$/;
const CACHE_TAG = "Signature: 8a477f597d28d172789f06886806bc55";

export async function unsavedWork({ root, admin, project, movedAside }: Checkout, keep: KeepWith): Promise<string | undefined> {
  const env = { GIT_DIR: admin, GIT_WORK_TREE: root };
  if (existsSync(join(admin, "index.lock"))) return "git is working in it";
  const halfDone = HALF_DONE.find((name) => existsSync(join(admin, name)));
  if (halfDone) return "a merge, rebase or similar is half done in it";

  const lists = keep === "tracked" ? ["--untracked-files=no"] : ["--untracked-files=normal", "--ignored=matching"];
  const entries = statusEntries(await git(root, ["-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", `--ignore-submodules=${movedAside ? "all" : "none"}`, ...lists], { env, timeoutMs: 5 * 60_000 }));
  const changed = entries.find(({ code }) => code !== "!!");
  if (changed) return `${changed.path} is not committed`;

  const unwatched = (await git(root, ["ls-files", "-v", "-z"], { env })).split("\0").filter((line) => /^[a-zS] /.test(line)).map((line) => line.slice(2));
  const hidden = unwatched.find((path) => existsSync(join(root, path)));
  if (hidden) return `git was told not to look at ${hidden}`;

  for (const { code, path } of entries) {
    if (code === "!!" && await couldBeMissed(root, project, path, keep)) return `${path} is only here`;
  }
  return undefined;
}

export async function unsavedRepository(folder: string, top = true): Promise<string | undefined> {
  const entries = await readdir(folder, { withFileTypes: true });
  const names = new Set(entries.map(({ name }) => name));
  const isRepository = names.has(".git") || ["HEAD", "objects", "refs"].every((name) => names.has(name));
  if (!top && isRepository && !await allPushed(folder)) return folder;
  for (const entry of entries) {
    const found = entry.isDirectory() && entry.name !== ".git" ? await unsavedRepository(join(folder, entry.name), false) : undefined;
    if (found) return found;
  }
  return undefined;
}

async function allPushed(repository: string): Promise<boolean> {
  try {
    const [status, ...answers] = await Promise.all([
      git(repository, ["-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--untracked-files=normal", "--ignored=matching"]),
      git(repository, ["stash", "list"]),
      git(repository, ["rev-list", "--max-count=1", "HEAD", "--branches", "--not", "--remotes", "--tags"]),
    ]);
    return answers.every((answer) => answer === "") && statusEntries(status).every(({ code, path }) => code === "!!" && !basename(path).startsWith(".env"));
  } catch {
    return false;
  }
}

const NAMED_AT_ONCE = 300;

export async function saveStrayCommits(root: string): Promise<void> {
  const passed = [...new Set((await git(root, ["log", "-g", "--format=%H", "HEAD"])).split("\n").filter(Boolean))];
  for (let from = 0; from < passed.length; from += NAMED_AT_ONCE) await saveStrays(root, passed.slice(from, from + NAMED_AT_ONCE));
}

async function saveStrays(root: string, passed: readonly string[]): Promise<void> {
  const stray = new Set((await git(root, ["rev-list", ...passed, "--not", "--branches", "--remotes", "--tags"])).split("\n"));
  const lost = passed.filter((commit) => stray.has(commit));
  if (!lost.length) return;
  const tips = (await git(root, ["merge-base", "--independent", ...lost])).split("\n");
  const who = { GIT_AUTHOR_NAME: "tako", GIT_AUTHOR_EMAIL: "tako", GIT_COMMITTER_NAME: "tako", GIT_COMMITTER_EMAIL: "tako" };
  const holding = await git(root, ["commit-tree", "HEAD^{tree}", ...tips.flatMap((tip) => ["-p", tip]), "-m", `Commits of ${basename(root)} that were on no branch`], { env: who });
  await git(root, ["update-ref", `refs/tako/cleared/${basename(root)}-${holding.slice(0, 8)}`, holding]);
}

function statusEntries(output: string): { code: string; path: string }[] {
  const fields = output.split("\0"), entries: { code: string; path: string }[] = [];
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]!;
    if (!field) continue;
    const code = field.slice(0, 2);
    entries.push({ code, path: field.slice(3).replace(/\/$/, "") });
    if (/[RC]/.test(code)) i++;
  }
  return entries;
}

async function couldBeMissed(root: string, project: string, path: string, keep: KeepWith): Promise<boolean> {
  const here = join(root, path), name = basename(path), stat = await lstat(here);
  if (stat.isSymbolicLink()) return false;
  if (keep === "any-file") return !(stat.isDirectory() && name === "node_modules");
  if (stat.isDirectory()) {
    if (MADE_AGAIN.has(name) || await isTaggedCache(here)) return false;
    const names = await readdir(here);
    for (const child of names) if (await couldBeMissed(root, project, join(path, child), keep)) return true;
    return false;
  }
  return !LEFT_BY_PROGRAMS.test(name) && !await sameFile(here, join(project, path));
}

async function isTaggedCache(folder: string): Promise<boolean> {
  const file = await open(join(folder, "CACHEDIR.TAG")).catch(() => undefined);
  if (!file) return false;
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(CACHE_TAG.length), 0, CACHE_TAG.length, 0);
    return buffer.toString("latin1", 0, bytesRead) === CACHE_TAG;
  } finally {
    await file.close();
  }
}

async function sameFile(one: string, other: string): Promise<boolean> {
  const [a, b] = await Promise.all([lstat(one), lstat(other).catch(() => undefined)]);
  if (!b?.isFile() || a.size !== b.size) return false;
  const [left, right] = await Promise.all([readFile(one), readFile(other)]);
  return left.equals(right);
}
