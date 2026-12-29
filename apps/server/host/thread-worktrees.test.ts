import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { NO_CLEARING } from "../../../packages/shared/worktree-clearing.ts";
import { createThreadWorktrees } from "./thread-worktrees.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const never = new AbortController().signal;

let base: string, garden: string;
const open = () => createThreadWorktrees({
  dataDir: join(base, "data"), settings: () => ({ ...NO_CLEARING, folder: base }), threads: () => [],
  projects: () => ({ ofFolder: async () => undefined, here: () => undefined }),
});
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "thread-worktrees-")));
  garden = join(base, "garden");
  mkdirSync(join(base, "data"));
  execFileSync("git", ["init", "-q", "-b", "main", garden]);
  writeFileSync(join(garden, "first.txt"), "first\n");
  git(garden, "add", "-A");
  git(garden, "commit", "-qm", "first");
});
afterEach(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const from = () => ({ repo: garden, commit: "HEAD", subfolder: "" });

it("keeps worktrees out of the project when they go into the folder that holds it", async () => {
  const { cwd } = await open().open(from());
  expect(cwd.startsWith(join(base, "garden-worktrees"))).toBe(true);
  expect(git(garden, "status", "--porcelain")).toBe("");
});

it("leaves nothing behind when the bot was stopped while the worktree was made", async () => {
  await expect(open().open(from(), () => { throw new Error("stopped"); })).rejects.toThrow("stopped");
  expect(git(garden, "worktree", "list").split("\n")).toHaveLength(1);
  expect(git(garden, "branch", "--list", "tako/*")).toBe("");
});

it("tells a thread about its worktree until a turn has read it, also after a restart", async () => {
  const { cwd } = await open().open(from());
  expect(await open().ready(cwd, never)).toContain("no .env files");
  expect(await open().ready(cwd, never)).toContain("no .env files");
  open().noteRead(cwd);
  expect(await open().ready(cwd, never)).toBe("");
});

it("says so when the project and the worktree are both gone", async () => {
  const { cwd } = await open().open(from());
  rmSync(cwd, { recursive: true });
  rmSync(garden, { recursive: true });
  expect(await open().ready(cwd, never)).toContain("its project's folder");
  expect(existsSync(cwd)).toBe(false);
});
