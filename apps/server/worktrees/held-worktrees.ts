import { existsSync } from "node:fs";
import { dirname } from "node:path";

import { clears, type ClearingRules } from "../../../packages/shared/worktree-clearing.ts";
import { clearWorktree } from "./clear.ts";
import { finishStopped, withFolder } from "./folder.ts";
import { hostBranch } from "./host.ts";
import { isIn, openWorktreeList, type ListedWorktree } from "./kept-list.ts";
import { bringBack, makeWorktree, undoWorktree, type MadeWorktree } from "./make.ts";
import { isMerged, nothingChanged } from "./merged.ts";
import { git } from "./git.ts";

const DAY_MS = 86_400_000;
const NEW_FOR_MS = 60 * 60_000;

export interface ThreadInWorktree { cwd: string; lastAt: number; archivedAt?: number; hasWork(): boolean }

export type Back = "there" | "cleared" | "vanished" | "lost";

export interface HeldWorktreesDeps {
  dataDir: string;
  threads(): readonly ThreadInWorktree[];
  rulesFor(repo: string): Promise<ClearingRules>;
  folderOf?(project: string): string | undefined;
  now?: () => number;
  log?: (line: string) => void;
}

export function createHeldWorktrees({ dataDir, threads, rulesFor, folderOf, now = Date.now, log = console.log }: HeldWorktreesDeps) {
  const list = openWorktreeList(dataDir);
  let sweeping: Promise<void> | undefined;

  const threadsIn = ({ root }: ListedWorktree) => threads().filter(({ cwd }) => isIn(cwd, root));

  async function due(worktree: ListedWorktree, rules: ClearingRules): Promise<boolean> {
    const inside = threadsIn(worktree), at = now(), days = rules.archivedDays;
    if (inside.some((thread) => thread.hasWork())) return false;
    if (!inside.length) {
      if (at - worktree.madeAt < NEW_FOR_MS) return false;
      if (rules.deleted) return true;
    } else {
      const lastAt = Math.max(worktree.madeAt, ...inside.map((thread) => thread.lastAt));
      if (rules.quietDays !== null && at - lastAt >= rules.quietDays * DAY_MS) return true;
      if (days !== null && inside.every(({ archivedAt }) => archivedAt !== undefined && at - archivedAt >= days * DAY_MS)) return true;
    }
    if (!rules.merged && !rules.unchanged) return false;
    const targets = await shippedTo(worktree.repo);
    return (rules.merged && await isMerged(worktree.root, targets)) || (rules.unchanged && await nothingChanged(worktree, targets));
  }

  async function sweepOne(worktree: ListedWorktree): Promise<void> {
    const rules = await rulesFor(worktree.repo);
    if (!clears(rules)) return;
    if (!existsSync(worktree.root)) {
      if (!threadsIn(worktree).length) list.drop(worktree.root);
      return;
    }
    if (!await due(worktree, rules)) return;
    const result = await clearWorktree(worktree, rules.keepWith, ({ branch, head }) => {
      const inside = threadsIn(worktree);
      if (inside.some((thread) => thread.hasWork())) return false;
      list.put({ ...worktree, branch, cleared: { at: now(), head } });
      return true;
    });
    if ("kept" in result) return log(`worktree ${worktree.root} stays: ${result.kept}`);
    log(`worktree ${worktree.root} cleared, its branch ${result.cleared.branch} stays`);
    if (!threadsIn(worktree).length) list.drop(worktree.root);
  }

  async function sweep(): Promise<void> {
    for (const parent of new Set(list.all().map(({ root }) => dirname(root)))) await finishStopped(parent);
    for (const worktree of list.all().filter(({ cleared }) => !cleared)) {
      await sweepOne(worktree).catch((error: Error) => log(`worktree ${worktree.root} stays: ${error.message}`));
    }
  }

  async function followRepo(worktree: ListedWorktree): Promise<string | undefined> {
    if (existsSync(worktree.repo)) return worktree.repo;
    const repo = worktree.project && folderOf?.(worktree.project);
    if (!repo || !existsSync(repo)) return undefined;
    if (existsSync(worktree.root)) await git(repo, ["worktree", "repair", worktree.root]);
    list.put({ ...worktree, repo });
    return repo;
  }

  function hold(made: MadeWorktree, project: string | undefined): MadeWorktree {
    const { repo, root, branch, start } = made;
    list.put({ repo, root, branch, start, madeAt: now(), project, needsSetup: true });
    return made;
  }

  return {
    async make({ project, ...from }: Parameters<typeof makeWorktree>[0] & { project?: string }): Promise<MadeWorktree> {
      return hold(await makeWorktree(from), project);
    },
    hold,

    async undo(made: MadeWorktree): Promise<void> {
      await undoWorktree(made);
      list.drop(made.root);
    },

    holding: list.holding,

    async back(folder: string): Promise<Back> {
      const held = list.holding(folder);
      if (held) await withFolder(held.root, async () => {});
      const listed = list.holding(folder);
      if (!listed) return "there";
      const repo = await followRepo(listed);
      if (!listed.cleared && existsSync(listed.root)) return "there";
      if (!repo) return "lost";
      const { cleared, madeAt, needsSetup: _, note: __, ...before } = { ...listed, repo };
      const { branch } = await bringBack({ ...before, head: cleared?.head ?? before.start });
      list.put({ ...before, branch, madeAt, needsSetup: true });
      return cleared ? "cleared" : "vanished";
    },

    setUp(root: string, note: string): void {
      const worktree = list.all().find((one) => one.root === root);
      if (worktree) list.put({ ...worktree, needsSetup: undefined, note });
    },

    noteRead(folder: string): void {
      const worktree = list.holding(folder);
      if (worktree?.note) list.put({ ...worktree, note: undefined });
    },

    sweep: (): Promise<void> => sweeping ??= sweep().finally(() => { sweeping = undefined; }),
  };
}

export type HeldWorktrees = ReturnType<typeof createHeldWorktrees>;

async function shippedTo(repo: string): Promise<string[]> {
  const host = await hostBranch(repo);
  const open = await git(repo, ["symbolic-ref", "--quiet", "HEAD"]).catch(() => "");
  if (!host) return open ? [open] : [];
  return [host.ref, `refs/heads/${host.branch}`];
}
