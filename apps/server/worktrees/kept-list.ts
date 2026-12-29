import { readFileSync } from "node:fs";
import { join, relative, isAbsolute, resolve } from "node:path";

import { z } from "zod";

import { writeFileAtomic } from "../atomic.ts";

const listed = z.object({
  repo: z.string(), root: z.string(), branch: z.string(), start: z.string(), madeAt: z.number(),
  cleared: z.object({ at: z.number(), head: z.string() }).optional(),
  project: z.string().optional(),
  needsSetup: z.boolean().optional(),
  note: z.string().optional(),
});
export type ListedWorktree = z.infer<typeof listed>;

export const isIn = (folder: string, root: string): boolean => {
  const inside = relative(root, resolve(folder));
  return inside === "" || (!inside.startsWith("..") && !isAbsolute(inside));
};

export function openWorktreeList(dataDir: string) {
  const file = join(dataDir, "worktrees.json");
  let worktrees: ListedWorktree[];
  try {
    worktrees = z.array(listed).parse(JSON.parse(readFileSync(file, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    worktrees = [];
  }
  const change = (next: ListedWorktree[]) => {
    writeFileAtomic(file, JSON.stringify(next, null, 2), { mode: 0o600 });
    worktrees = next;
  };
  return {
    all: (): readonly ListedWorktree[] => worktrees,
    holding: (folder: string) => worktrees.find(({ root }) => isIn(folder, root)),
    put: (worktree: ListedWorktree) => change([...worktrees.filter(({ root }) => root !== worktree.root), worktree]),
    drop: (gone: string) => change(worktrees.filter(({ root }) => root !== gone)),
  };
}
