import { existsSync } from "node:fs";
import { rename } from "node:fs/promises";
import { basename, join, relative } from "node:path";

import type { KeepWith } from "../../../packages/shared/worktree-clearing.ts";
import { checkingAt, clearedAt, deleteTree, madeByTako, putBack, withFolder } from "./folder.ts";
import { git, gitProblem } from "./git.ts";
import { inUse } from "./in-use.ts";
import { forgetWorktree, type ClearedWorktree, type Worktree } from "./make.ts";
import { saveStrayCommits, unsavedRepository, unsavedWork } from "./unsaved.ts";

export type Clearing = { cleared: ClearedWorktree } | { kept: string };
export type Leave = (as: ClearedWorktree) => boolean | Promise<boolean>;

const IN_USE = "a program is still running in it";

export function clearWorktree(worktree: Worktree, keep: KeepWith, leave: Leave): Promise<Clearing> {
  const { repo, root } = worktree;
  return withFolder(root, async () => {
    await putBack(root);
    const admin = existsSync(root) ? await madeByTako(root) : undefined;
    if (!admin) return { kept: "Tako did not make it" };
    if (existsSync(join(admin, "locked"))) return { kept: "it is locked" };

    const at = await standsOn(root, admin);
    if (!at) return { kept: "it is on no branch" };
    const reason = async (folder: string): Promise<string | undefined> =>
      await unsavedWork({ root: folder, admin, project: repo, movedAside: folder !== root }, keep) ?? (await inUse(folder, basename(root)) ? IN_USE : undefined);
    let before: string | undefined;
    try {
      const repository = await unsavedRepository(root);
      before = repository ? `the repository ${relative(root, repository)} in it has work that is only here` : await reason(root);
    } catch (error) {
      before = `it could not be read: ${gitProblem(error)}`;
    }
    if (before) return { kept: before };
    await saveStrayCommits(root);

    const checking = checkingAt(root), cleared = { ...worktree, ...at };
    try {
      await rename(root, checking);
    } catch (error) {
      if (["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "")) return { kept: IN_USE };
      throw error;
    }
    const gone = clearedAt(root);
    try {
      const now = await standsOn(checking, admin);
      const after = await reason(checking) ?? (now?.head !== at.head || now.branch !== at.branch ? "its branch moved" : await leave(cleared) ? undefined : "its thread goes on");
      if (after) return { kept: after };
      await rename(checking, gone);
    } finally {
      await putBack(root);
    }
    await forgetWorktree(repo, root);
    await deleteTree(gone).catch(() => {});
    return { cleared };
  });
}

async function standsOn(root: string, admin: string): Promise<{ branch: string; head: string } | undefined> {
  const env = { GIT_DIR: admin, GIT_WORK_TREE: root };
  try {
    const branch = await git(root, ["symbolic-ref", "--quiet", "HEAD"], { env });
    const head = await git(root, ["rev-parse", "--verify", "--quiet", `${branch}^{commit}`], { env });
    return branch.startsWith("refs/heads/") ? { branch: branch.slice("refs/heads/".length), head } : undefined;
  } catch {
    return undefined;
  }
}
