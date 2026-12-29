import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { resetPathCache } from "../env-path.ts";
import { createThreadWorktrees } from "../host/thread-worktrees.ts";
import { worktreeSettings } from "./rules.ts";
import { startPoint } from "./start-point.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

let root: string, repo: string, dataDir: string;
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "start-point-")));
  repo = join(root, "site");
  dataDir = join(root, "data");
  mkdirSync(join(repo, "app"), { recursive: true });
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "core.autocrlf", "false");
  writeFileSync(join(repo, "app", "page.txt"), "committed\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "first");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const open = async (folder: string) => {
  const start = await startPoint(folder);
  if ("error" in start) throw new Error(start.error);
  const worktrees = createThreadWorktrees({ dataDir, settings: () => worktreeSettings(undefined), projects: () => ({ ofFolder: async () => undefined, here: () => undefined }), threads: () => [] });
  return { ...start, ...await worktrees.open(start.from), worktrees };
};

describe("where a thread's own worktree starts", () => {
  it("starts from the folder's commit on its own branch, in the same subfolder, and says that uncommitted edits stayed out", async () => {
    writeFileSync(join(repo, "app", "page.txt"), "edited, not committed\n");
    const { cwd, made, told, worktrees } = await open(join(repo, "app"));

    expect(cwd).toBe(join(made.root, "app"));
    expect(readFileSync(join(cwd, "page.txt"), "utf8")).toBe("committed\n");
    expect(told).toContain("Uncommitted changes in");
    expect(worktrees.describe(cwd)).toEqual({ worktree: { path: cwd, branch: made.branch } });
    expect(worktrees.describe(repo)).toEqual({});
  });

  it("starts a helper's worktree from the commit of the worktree its thread works in", async () => {
    const thread = await open(repo);
    writeFileSync(join(thread.cwd, "more.txt"), "more\n");
    git(thread.cwd, "add", ".");
    git(thread.cwd, "commit", "-qm", "more");
    const helper = await open(thread.cwd);
    expect(git(helper.cwd, "rev-parse", "HEAD")).toBe(git(thread.cwd, "rev-parse", "HEAD"));
    expect(helper.made.branch).not.toBe(thread.made.branch);
  });

  it("refuses a folder that is not a git repository, or one with no commit yet", async () => {
    const plain = join(root, "plain");
    mkdirSync(plain);
    expect(await startPoint(plain)).toEqual({ error: expect.stringContaining("is not one") });
    git(plain, "init", "-q");
    expect(await startPoint(plain)).toEqual({ error: expect.stringContaining("has none yet") });
    expect(await startPoint(undefined)).toEqual({ error: expect.stringContaining("name the project") });
  });

  it("says git is missing, not that the folder is no repository, when git cannot be found", async () => {
    vi.stubEnv("TAKO_TEST_SEALED_PATH", "1");
    vi.stubEnv("PATH", join(root, "empty"));
    resetPathCache();
    try {
      expect(await startPoint(repo)).toEqual({ error: expect.stringContaining("git was not found on this computer") });
    } finally {
      vi.unstubAllEnvs();
      resetPathCache();
    }
  });
});
