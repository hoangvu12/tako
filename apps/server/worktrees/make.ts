import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { deleteTree, madeByTako, OURS, putBack, setAside, withFolder } from "./folder.ts";
import { adminFolder, commitAt, git, gitProblem, LONG_GIT_MS, mainCheckout } from "./git.ts";

export interface Worktree { repo: string; root: string; branch: string; start: string }
export type MadeWorktree = Worktree & { madeBranch: boolean };
export type ClearedWorktree = Worktree & { head: string };

const token = () => randomBytes(4).toString("hex");

export const worktreesDir = (dataDir: string): string => join(dataDir, "worktrees");
export const worktreeParent = (repo: string, dataDir: string): string => join(worktreesDir(dataDir), basename(repo));

export async function makeWorktree({ repo: folder, commit, into, branch: named }: { repo: string; commit: string; into: string; branch?: string }): Promise<MadeWorktree> {
  const repo = await mainCheckout(folder), name = token();
  const branch = named ?? `tako/${name}`, root = join(into, `tako-${name}`);
  const start = await commitAt(repo, commit);
  if (!start) throw new Error(`Unable to create the worktree: ${repo} has no commit ${commit}.`);
  const standsAt = await commitAt(repo, `refs/heads/${branch}`);
  if (standsAt && standsAt !== start) throw new Error(`Unable to create the worktree: the branch ${branch} exists already and stands at another commit.`);
  await mkdir(into, { recursive: true });
  const made = { repo, root, branch, start, madeBranch: !standsAt };
  try {
    await checkOut(made, standsAt ? undefined : start);
  } catch (error) {
    await undoWorktree(made);
    throw new Error(`Unable to create the worktree: ${gitProblem(error)}`, { cause: error });
  }
  return made;
}

export async function undoWorktree({ repo, root, branch, madeBranch }: MadeWorktree): Promise<void> {
  if (existsSync(root)) await deleteTree(root);
  await forgetWorktree(repo, root);
  if (madeBranch) await git(repo, ["branch", "-D", branch]).catch(() => {});
}

export const forgetWorktree = async (repo: string, root: string): Promise<void> => {
  await git(repo, ["worktree", "remove", "--force", "--force", root]).catch(() => {});
};

export function bringBack({ head, ...worktree }: ClearedWorktree): Promise<Worktree> {
  const { repo, root, branch } = worktree;
  return withFolder(root, async () => {
    await putBack(root);
    if (existsSync(root) && await madeByTako(root)) return worktree;
    await setAside(root);
    await forgetWorktree(repo, root);
    await mkdir(dirname(root), { recursive: true });
    const tip = await commitAt(repo, `refs/heads/${branch}`), from = tip ?? await commitAt(repo, head);
    if (!from) throw new Error(`The worktree can't come back: the branch ${branch} and its last commit are gone from ${repo}.`);
    const openElsewhere = (await git(repo, ["worktree", "list", "--porcelain"])).split(/\r?\n/).includes(`branch refs/heads/${branch}`);
    const back = openElsewhere ? { ...worktree, branch: `tako/${token()}` } : worktree;
    try {
      await checkOut(back, tip && !openElsewhere ? undefined : from);
    } catch (error) {
      if (existsSync(root)) await deleteTree(root);
      await forgetWorktree(repo, root);
      throw new Error(`The worktree can't come back: ${gitProblem(error)}`, { cause: error });
    }
    return back;
  });
}

async function checkOut({ repo, root, branch }: Worktree, newBranchAt: string | undefined): Promise<void> {
  const which = newBranchAt === undefined ? [root, branch] : ["-b", branch, root, newBranchAt];
  try {
    await git(repo, ["worktree", "add", "--quiet", ...which], { timeoutMs: LONG_GIT_MS });
  } catch (error) {
    if (!await onlyHookFailed(root)) throw error;
  }
  await writeFile(join((await adminFolder(root))!, OURS), "");
}

async function onlyHookFailed(root: string): Promise<boolean> {
  const admin = await adminFolder(root);
  if (!admin || existsSync(join(admin, "locked")) || !await commitAt(root, "HEAD")) return false;
  return (await git(root, ["status", "--porcelain", "--untracked-files=no"], { timeoutMs: LONG_GIT_MS })) === "";
}
