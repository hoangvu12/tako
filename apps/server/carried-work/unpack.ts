import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, rmdirSync, rmSync } from "node:fs";

import { moveFolder } from "../projects/folder.ts";
import { makeWorktree, undoWorktree, type MadeWorktree } from "../worktrees/make.ts";
import { ARRIVED_WORK, branchesOf, CannotCarry, WORK_REF, type Branch, type CarriedWork } from "./pack.ts";
import { GitError, gitLine, runGit } from "./run-git.ts";

const ARRIVED_HEAD = "refs/tako/arrived-head";

const succeeds = (asked: Promise<unknown>): Promise<boolean> => asked.then(() => true, (error: unknown) => {
  if (error instanceof GitError && error.exitCode === 1) return false;
  throw error;
});

export async function commitsHeld(repo: string, offered: readonly string[]): Promise<string[]> {
  const reachable = new Set((await runGit(repo, ["rev-list", "--all"])).split("\n"));
  return offered.filter((commit) => reachable.has(commit));
}

const commitOf = async (repo: string, branch: string): Promise<string | null> => (await gitLine(repo, ["for-each-ref", "--format=%(objectname)", `refs/heads/${branch}`])) || null;
const isCheckedOut = async (repo: string, branch: string) => (await runGit(repo, ["worktree", "list", "--porcelain", "-z"])).split("\0").includes(`branch refs/heads/${branch}`);
const isAncestor = (repo: string, older: string, newer: string) => succeeds(runGit(repo, ["merge-base", "--is-ancestor", older, newer]));

async function withArrived<T>(repo: string, file: string, ref: string, use: () => Promise<T>): Promise<T> {
  const arrived = `refs/tako/arrived/${randomUUID()}`;
  await runGit(repo, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", file, `${ref}:${arrived}`]);
  try { return await use(); } finally { await runGit(repo, ["update-ref", "-d", arrived]); }
}

const knowsFileKinds = async (repo: string) => await gitLine(repo, ["config", "--type=bool", "--default=true", "core.fileMode"]) === "true";

export interface UnpackedWork { worktree: MadeWorktree; undo(): Promise<void> }

async function moveBranchForward(repo: string, branch: string, tip: string): Promise<{ branch?: string; back(): Promise<void> }> {
  const before = await commitOf(repo, branch);
  if (before === null) return { branch, back: async () => {} };
  if (await isCheckedOut(repo, branch)) return { back: async () => {} };
  if (!await isAncestor(repo, before, tip)) throw new CannotCarry(`The branch ${branch} there has commits this one lacks. Bring the two together first.`);
  await runGit(repo, ["update-ref", `refs/heads/${branch}`, tip, before]);
  return { branch, back: async () => { await runGit(repo, ["update-ref", `refs/heads/${branch}`, before, tip]); } };
}

export async function unpackWork({ repo, file, work, into }: { repo: string; file: string; work: CarriedWork; into: string }): Promise<UnpackedWork> {
  return withArrived(repo, file, WORK_REF, async () => {
    const { branch, back } = work.branch === null ? { back: async () => {} } : await moveBranchForward(repo, work.branch, work.tip);
    let worktree: MadeWorktree | undefined;
    const undo = async () => {
      try { if (worktree) await undoWorktree(worktree); } finally { await back(); }
    };
    try {
      worktree = await makeWorktree({ repo, commit: work.tip, into, branch });
      await runGit(worktree.root, ["read-tree", "-m", "-u", work.tip, work.files]);
      await runGit(worktree.root, ["read-tree", work.staged]);
      await runGit(worktree.root, ["status", "--porcelain"]);
      if (!await knowsFileKinds(worktree.root)) await runGit(worktree.root, ["update-ref", ARRIVED_WORK, work.files]);
      return { worktree, undo };
    } catch (error) {
      await undo();
      throw error;
    }
  });
}

export const besideName = ({ branch, tip }: Branch): string => `${branch}-${tip.slice(0, 8)}`;

export async function placeBranch(repo: string, { branch, tip }: Branch): Promise<Branch> {
  const known = await branchesOf(repo), before = known.find((one) => one.branch === branch)?.tip;
  if (before === tip) return { branch, tip };
  const onlyCaseDiffers = known.some((one) => one.branch !== branch && one.branch.toLowerCase() === branch.toLowerCase());
  const free = !onlyCaseDiffers && !await isCheckedOut(repo, branch) && (before === undefined || await isAncestor(repo, before, tip));
  const name = free ? branch : besideName({ branch, tip });
  await runGit(repo, ["update-ref", `refs/heads/${name}`, tip]);
  return { branch: name, tip };
}

export async function unpackBranches({ repo, file, branches }: { repo: string; file: string; branches: readonly Branch[] }): Promise<Branch[]> {
  const placed: Branch[] = [];
  for (const one of branches) placed.push(await withArrived(repo, file, `refs/heads/${one.branch}`, () => placeBranch(repo, one)));
  return placed;
}

export async function unpackProject({ file, unfinished, folder, branch, cloneUrl }: { file: string; unfinished: string; folder: string; branch: string | null; cloneUrl?: string }): Promise<void> {
  if (existsSync(folder) && readdirSync(folder).length) throw new CannotCarry(`${folder} already holds something else.`);
  try {
    await runGit(".", ["init", "--quiet", unfinished]);
    await runGit(unfinished, ["fetch", "--quiet", "--update-head-ok", file, "+refs/heads/*:refs/heads/*", "+refs/tags/*:refs/tags/*", `+HEAD:${ARRIVED_HEAD}`]);
    if (branch) await runGit(unfinished, ["symbolic-ref", "HEAD", `refs/heads/${branch}`]);
    else await runGit(unfinished, ["update-ref", "--no-deref", "HEAD", await gitLine(unfinished, ["rev-parse", ARRIVED_HEAD])]);
    await runGit(unfinished, ["update-ref", "-d", ARRIVED_HEAD]);
    await runGit(unfinished, ["reset", "--quiet", "--hard"]);
    if (cloneUrl) await runGit(unfinished, ["remote", "add", "origin", cloneUrl]);
    if (existsSync(folder)) rmdirSync(folder);
    moveFolder(unfinished, folder);
  } catch (error) {
    rmSync(unfinished, { recursive: true, force: true });
    throw error;
  }
}
