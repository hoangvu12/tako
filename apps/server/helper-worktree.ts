import { execFileSync } from "node:child_process";
import { isAbsolute, join, relative, resolve } from "node:path";

import { augmentedPath } from "./env-path.ts";
import { git, mainCheckout } from "./worktrees/git.ts";
import { makeWorktree, worktreeParent, worktreesDir } from "./worktrees/make.ts";

const gitEnv = () => ({ ...process.env, PATH: augmentedPath() });

export type WorktreeBase = { repo: string; commit: string; subfolder: string };
export type HelperWorktree = { root: string; cwd: string; branch: string };

const SHARED = 'Use isolation "shared" to work in your folder.';

export async function worktreeBase(folder: string | undefined): Promise<WorktreeBase | { error: string }> {
  if (!folder) return { error: `Isolation "worktree" needs this conversation's own project folder, and it has none here. ${SHARED}` };
  let repo: string;
  try { repo = await git(folder, ["rev-parse", "--show-toplevel"]); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { error: `Isolation "worktree" needs git, and git was not found on this computer. ${SHARED}` };
    return { error: `Isolation "worktree" needs your folder to be a git repository, and ${folder} is not one. ${SHARED}` };
  }
  let commit: string;
  try { commit = await git(folder, ["rev-parse", "--verify", "HEAD^{commit}"]); } catch {
    return { error: `Isolation "worktree" starts from your folder's current commit, and ${repo} has no commit yet. ${SHARED}` };
  }
  return { repo, commit, subfolder: (await git(folder, ["rev-parse", "--show-prefix"])).replace(/\/$/, "") };
}

export async function createHelperWorktree(base: WorktreeBase, dataDir: string): Promise<HelperWorktree> {
  const { root, branch } = await makeWorktree({ repo: base.repo, commit: base.commit, into: worktreeParent(await mainCheckout(base.repo), dataDir) });
  return { root, cwd: join(root, base.subfolder), branch };
}

export function worktreeField(cwd: string | null | undefined, dataDir: string): { worktree?: { path: string; branch?: string } } {
  if (!cwd) return {};
  const inside = relative(worktreesDir(dataDir), resolve(cwd));
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) return {};
  try {
    const branch = execFileSync("git", ["-C", cwd, "branch", "--show-current"], { windowsHide: true, timeout: 5_000, encoding: "utf8", env: gitEnv() }).trim();
    return { worktree: { path: cwd, ...(branch ? { branch } : {}) } };
  } catch {
    return { worktree: { path: cwd } };
  }
}
