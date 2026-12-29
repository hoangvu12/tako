import { z } from "zod";

import type { JobFolder, WorkBroughtHere } from "../runtime/types.ts";
import { commitAt, gitAgrees } from "../worktrees/git.ts";
import { newestCode } from "../worktrees/start.ts";
import { folderInside, stateBeforeWork } from "./projects-elsewhere.ts";

export const workPlace = z.object({ path: z.string().min(1), subfolder: z.string(), tip: z.string().optional(), commitsGoBack: z.boolean(), worktree: z.boolean() });
type WorkPlace = z.infer<typeof workPlace>;

async function startOfWorktree(path: string, tip: string | undefined): Promise<string> {
  const newest = await newestCode(path);
  if (!newest) throw new Error(`${path} has no commit yet, so a worktree can't be made of it.`);
  const isSentNewer = tip !== undefined && await commitAt(path, tip) !== undefined && !await gitAgrees(path, ["merge-base", "--is-ancestor", tip, newest.commit]);
  return isSentNewer ? tip : newest.commit;
}

export async function takePlace({ path, subfolder, tip, commitsGoBack, worktree }: WorkPlace): Promise<{ folder: JobFolder; broughtHere: WorkBroughtHere }> {
  const broughtHere = { ...await stateBeforeWork(path), commitsGoBack };
  if (!worktree) return { folder: { cwd: folderInside(path, subfolder) }, broughtHere };
  return { folder: { cwd: path, makeWorktreeOf: { repo: path, commit: await startOfWorktree(path, tip), subfolder } }, broughtHere };
}
