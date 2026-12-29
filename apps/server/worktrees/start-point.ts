import { resolve } from "node:path";

import { git, mainCheckout } from "./git.ts";
import { newestCode, type NewestCode } from "./start.ts";

export interface StartPoint { repo: string; commit: string; subfolder: string }

const SHARED = 'Use isolation "shared" to work in your folder.';

export async function startPoint(folder: string | undefined): Promise<{ from: StartPoint; told: string } | { error: string }> {
  if (!folder) return { error: `Isolation "worktree" needs a project's folder: name the project. ${SHARED}` };
  let repo: string;
  try { repo = await git(folder, ["rev-parse", "--show-toplevel"]); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { error: `Isolation "worktree" needs git, and git was not found on this computer. ${SHARED}` };
    return { error: `Isolation "worktree" needs a git repository, and ${folder} is not one. ${SHARED}` };
  }
  const newest = await newestCode(folder);
  if (!newest) return { error: `Isolation "worktree" starts from a commit, and ${repo} has none yet. ${SHARED}` };
  const inWorktree = await isWorktree(folder);
  const commit = inWorktree ? await git(folder, ["rev-parse", "HEAD"]) : newest.commit;
  const subfolder = (await git(folder, ["rev-parse", "--show-prefix"])).replace(/\/$/, "");
  const leftOut = newest.uncommitted ? ` Uncommitted changes in ${repo} are not in it: say so to the person.` : "";
  return { from: { repo: await mainCheckout(folder), commit, subfolder }, told: `${inWorktree ? `It starts from the last commit in ${repo}.` : startsFrom(newest, repo)}${leftOut}` };
}

function startsFrom({ from, hostReached }: NewestCode, repo: string): string {
  if (from === "folder") return `It starts from the last commit in ${repo}.`;
  return hostReached ? "It starts from the newest code on the host." : "The host couldn't be reached, so it starts from the last code fetched from there.";
}

const isWorktree = async (folder: string): Promise<boolean> => {
  const [own, shared] = (await git(folder, ["rev-parse", "--git-dir", "--git-common-dir"])).split(/\r?\n/).map((path) => resolve(folder, path));
  return own !== shared;
};
