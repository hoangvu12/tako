import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { NO_CLEARING, type ClearingRules } from "../../../packages/shared/worktree-clearing.ts";
import { createHeldWorktrees, type ThreadInWorktree } from "./held-worktrees.ts";

const DAY = 86_400_000;
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const commit = (folder: string, name: string) => { writeFileSync(join(folder, name), `${name}\n`); git(folder, "add", "-A"); git(folder, "commit", "-qm", name); };

let base: string, repo: string, threads: ThreadInWorktree[], rules: ClearingRules, at: number, folder: string | undefined;
const open = () => createHeldWorktrees({ dataDir: base, threads: () => threads, rulesFor: async () => rules, folderOf: () => folder, now: () => at, log: () => {} });
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "held-worktrees-")));
  repo = join(base, "garden");
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  commit(repo, "first.txt");
  [threads, rules, at, folder] = [[], NO_CLEARING, Date.now(), undefined];
});
afterEach(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

async function threadInWorktree(work = true) {
  const { root, branch } = await open().make({ repo, commit: "HEAD", into: join(base, "made") });
  if (work) commit(root, `${branch.slice(5)}.txt`);
  const thread: ThreadInWorktree = { cwd: root, lastAt: at, hasWork: () => false };
  threads.push(thread);
  return { root, branch, thread };
}
const staysThenGoes = async (root: string, change: () => void) => {
  await open().sweep();
  expect(existsSync(root)).toBe(true);
  change();
  await open().sweep();
  expect(existsSync(root)).toBe(false);
};

it("clears nothing until a rule is on", async () => {
  const { root } = await threadInWorktree(false);
  threads = [];
  at += 400 * DAY;
  await staysThenGoes(root, () => { rules = { ...NO_CLEARING, deleted: true }; });
});

it("clears one when its thread is deleted, not one whose thread is only about to start", async () => {
  rules = { ...NO_CLEARING, deleted: true };
  const { root } = await threadInWorktree();
  threads = [];
  await staysThenGoes(root, () => { at += 2 * 60 * 60_000; });
  expect(git(repo, "branch", "--list", "tako/*")).not.toBe("");
});

it("clears one when its work is merged", async () => {
  rules = { ...NO_CLEARING, merged: true };
  const { root, branch } = await threadInWorktree();
  await staysThenGoes(root, () => git(repo, "merge", "-q", "--no-ff", "-m", "merge", branch));
});

it("clears one in which nothing changed", async () => {
  rules = { ...NO_CLEARING, unchanged: true };
  const [worked, looked] = [await threadInWorktree(), await threadInWorktree(false)];
  await open().sweep();
  expect([worked, looked].map(({ root }) => existsSync(root))).toEqual([true, false]);
});

it("clears one after its thread was quiet for the days chosen", async () => {
  rules = { ...NO_CLEARING, quietDays: 7 };
  const { root, thread } = await threadInWorktree();
  at += 6 * DAY;
  await open().sweep();
  thread.lastAt = at;
  at += 6 * DAY;
  await staysThenGoes(root, () => { at += DAY; });
});

it("clears one after its threads were archived for the days chosen, all of them", async () => {
  rules = { ...NO_CLEARING, archivedDays: 3 };
  const { root, thread } = await threadInWorktree();
  const helper: ThreadInWorktree = { ...thread };
  threads.push(helper);
  thread.archivedAt = at;
  at += 4 * DAY;
  await open().sweep();
  helper.archivedAt = at;
  await staysThenGoes(root, () => { at += 3 * DAY; });
});

it("never clears one whose thread works or waits, or one with an uncommitted file", async () => {
  rules = { ...NO_CLEARING, quietDays: 1 };
  const { root, thread } = await threadInWorktree();
  thread.hasWork = () => true;
  at += 30 * DAY;
  await open().sweep();
  thread.hasWork = () => false;
  writeFileSync(join(root, "draft.txt"), "draft\n");
  await staysThenGoes(root, () => rmSync(join(root, "draft.txt")));
});

it("brings one back on its branch, also after a restart, and leaves other folders alone", async () => {
  rules = { ...NO_CLEARING, quietDays: 1 };
  const { root, branch } = await threadInWorktree();
  at += 2 * DAY;
  await open().sweep();
  expect(existsSync(root)).toBe(false);
  expect(await open().back(join(root, "deep"))).toBe("cleared");
  expect(git(root, "branch", "--show-current")).toBe(branch);
  expect(readFileSync(join(root, `${branch.slice(5)}.txt`), "utf8")).toContain(".txt");
  expect(await open().back(root)).toBe("there");
  expect(await open().back(repo)).toBe("there");
});

it("follows a project whose folder moved, and says when it is gone", async () => {
  rules = { ...NO_CLEARING, quietDays: 1 };
  const make = async () => { const { root } = await open().make({ repo, commit: "HEAD", into: join(base, "made"), project: "p" }); commit(root, "work.txt"); threads.push({ cwd: root, lastAt: at, hasWork: () => false }); return root; };
  const cleared = await make();
  at += 2 * DAY;
  await open().sweep();
  const kept = await make(), moved = join(base, "moved");
  renameSync(repo, moved);
  expect(await open().back(cleared)).toBe("lost");
  folder = moved;
  expect(await open().back(cleared)).toBe("cleared");
  expect(await open().back(kept)).toBe("there");
  for (const root of [cleared, kept]) expect(git(root, "log", "-1", "--format=%s")).toBe("work.txt");
});

it("says when a worktree was removed by somebody else", async () => {
  const { root } = await threadInWorktree();
  rmSync(root, { recursive: true });
  expect(await open().back(root)).toBe("vanished");
});
