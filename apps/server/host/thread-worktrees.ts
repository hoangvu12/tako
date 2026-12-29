import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";

import type { WorktreeSettings } from "../../../packages/shared/worktree-clearing.ts";
import { augmentedPath } from "../env-path.ts";
import type { Projects } from "../projects/projects.ts";
import { createHeldWorktrees, type ThreadInWorktree } from "../worktrees/held-worktrees.ts";
import type { ListedWorktree } from "../worktrees/kept-list.ts";
import { worktreesDir, type MadeWorktree } from "../worktrees/make.ts";
import { rulesOf } from "../worktrees/rules.ts";
import { runSetup } from "../worktrees/setup.ts";
import { startPoint, type StartPoint } from "../worktrees/start-point.ts";

const SWEEP_MS = 15 * 60_000;

const BACK_LINE = {
  there: "",
  cleared: "This thread's worktree had been cleared and is back, with everything that was committed. ",
  vanished: "This thread's worktree was removed outside Tako, so it was made again from the last commit Tako knows of: look in the project's other branches for newer work. ",
};

export interface ThreadWorktreesDeps {
  dataDir: string;
  settings(): WorktreeSettings;
  projects(): Pick<Projects, "ofFolder" | "here">;
  threads(): readonly ThreadInWorktree[];
}

export type OpenedWorktree = { cwd: string; made: MadeWorktree };
type InProject = { cwd?: string | null; project?: string };

export function createThreadWorktrees({ dataDir, settings, projects, threads }: ThreadWorktreesDeps) {
  const projectOf = async (repo: string) => (await projects().ofFolder(repo))?.project;
  const held = createHeldWorktrees({ dataDir, threads, rulesFor: async (repo) => rulesOf(await projectOf(repo), settings()), folderOf: (project) => projects().here(project) });
  const settingUp = new Map<string, Promise<void>>();
  const holds = (folder: string | null | undefined): folder is string => Boolean(folder && held.holding(folder));

  const parentFor = (repo: string): string => {
    const named = join(settings().folder ?? worktreesDir(dataDir), basename(repo));
    return existsSync(join(named, ".git")) ? `${named}-worktrees` : named;
  };
  const openedAt = (made: MadeWorktree, subfolder: string): OpenedWorktree => {
    const inside = join(made.root, subfolder);
    return { cwd: existsSync(inside) ? inside : made.root, made };
  };

  async function open({ repo, commit, subfolder }: StartPoint, assertWanted: () => void = () => {}): Promise<OpenedWorktree> {
    const made = await held.make({ repo, commit, into: parentFor(repo), project: (await projectOf(repo))?.id });
    try {
      assertWanted();
    } catch (error) {
      await held.undo(made);
      throw error;
    }
    return openedAt(made, subfolder);
  }

  async function openArrived({ repo, subfolder }: Omit<StartPoint, "commit">, unpack: (into: string) => Promise<MadeWorktree>): Promise<OpenedWorktree> {
    return openedAt(held.hold(await unpack(parentFor(repo)), (await projectOf(repo))?.id), subfolder);
  }

  async function setUp({ repo, root, branch }: ListedWorktree, back: keyof typeof BACK_LINE, signal: AbortSignal): Promise<void> {
    const project = await projectOf(repo), command = project?.setupCommand;
    const place = `${BACK_LINE[back]}This is a git worktree of ${repo}, on the branch ${branch}. Commit your work there; nothing merges it by itself.`;
    const save = project ? ` Then save the one command that does it, which gets the project's folder as $TAKO_PROJECT: tako_action project.set-setup-command, projectId ${project.id}.` : "";
    if (!command) {
      return held.setUp(root, `${place} Only what Git keeps is in it: no installed packages, no .env files. When the work needs them, install them and copy the files from the project's folder.${save}`);
    }
    const result = await runSetup(command, { root, project: repo, signal });
    if (signal.aborted) return;
    held.setUp(root, result.ok ? `${place} The project's setup command ran in it: ${command}`
      : `${place} The project's setup command failed in it (${result.why}): ${command}\n${result.output}\nRepair the setup here.${save}`);
  }

  return {
    open,
    openArrived,
    holds,
    undo: ({ made }: OpenedWorktree): Promise<void> => held.undo(made),

    startFor: (thread: InProject | null | undefined, place: InProject | undefined) =>
      startPoint((place?.project && place.project === thread?.project && holds(thread?.cwd) ? thread.cwd : place?.cwd) ?? undefined),

    async ready(folder: string | null | undefined, signal: AbortSignal): Promise<string> {
      if (!holds(folder)) return "";
      const back = await held.back(folder);
      if (back === "lost") return `\n\n[This thread's worktree is gone, and so is its project's folder ${held.holding(folder)!.repo}. Tell the person.]`;
      for (let worktree = held.holding(folder)!; worktree.needsSetup && !signal.aborted; worktree = held.holding(folder)!) {
        const { root } = worktree;
        const running = settingUp.get(root) ?? setUp(worktree, back, signal).finally(() => settingUp.delete(root));
        settingUp.set(root, running);
        await running;
      }
      const { note } = held.holding(folder)!;
      return note ? `\n\n[${note}]` : "";
    },

    noteRead(folder: string | null | undefined): void {
      if (folder) held.noteRead(folder);
    },

    describe(folder: string | null | undefined): { worktree?: { path: string; branch?: string } } {
      if (!holds(folder)) return {};
      try {
        const branch = execFileSync("git", ["-C", folder, "branch", "--show-current"], { windowsHide: true, timeout: 5_000, encoding: "utf8", env: { ...process.env, PATH: augmentedPath() } }).trim();
        return { worktree: { path: folder, ...(branch ? { branch } : {}) } };
      } catch {
        return { worktree: { path: folder } };
      }
    },

    startSweeping(everyMs = Number(process.env.TAKO_WORKTREE_SWEEP_MS) || SWEEP_MS): void {
      const sweep = () => void held.sweep().catch((error: Error) => console.warn(`worktrees: ${error.message}`));
      setTimeout(sweep, Math.min(everyMs, 60_000)).unref();
      setInterval(sweep, everyMs).unref();
    },
  };
}

export type ThreadWorktrees = ReturnType<typeof createThreadWorktrees>;
