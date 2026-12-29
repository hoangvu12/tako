import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { KeepWith } from "../../../packages/shared/worktree-clearing.ts";
import { resetPathCache } from "../env-path.ts";
import { clearWorktree, type Clearing } from "./clear.ts";
import { finishStopped } from "./folder.ts";
import { hostBranch } from "./host.ts";
import { bringBack, makeWorktree, undoWorktree, type MadeWorktree } from "./make.ts";
import { isMerged, nothingChanged } from "./merged.ts";
import { runSetup } from "./setup.ts";
import { newestCode } from "./start.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const write = (folder: string, name: string, text: string) => { mkdirSync(join(folder, name, ".."), { recursive: true }); writeFileSync(join(folder, name), text); };
const commit = (folder: string, name: string, text = `${name}\n`) => { write(folder, name, text); git(folder, "add", "-A"); git(folder, "commit", "-qm", name); return git(folder, "rev-parse", "HEAD"); };

let base: string, host: string, repo: string, colleague: string, into: string;
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "worktrees-")));
  [host, repo, colleague, into] = ["host.git", "garden", "colleague", "made"].map((name) => join(base, name)) as [string, string, string, string];
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", host]);
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git(repo, "config", "core.autocrlf", "false");
  write(repo, ".gitignore", ".env\nnode_modules\ndist\nnotes/\n");
  write(repo, "poem.txt", "one\ntwo\nthree\n");
  commit(repo, "first.txt");
  git(repo, "remote", "add", "origin", host);
  git(repo, "push", "-qu", "origin", "main");
  execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", host, colleague]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  resetPathCache();
  rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const make = (from = "HEAD"): Promise<MadeWorktree> => makeWorktree({ repo, commit: from, into });
const clear = (made: MadeWorktree, keep: KeepWith = "uncommitted", due = true): Promise<Clearing> => clearWorktree(made, keep, () => due);
const expectStays = async (made: MadeWorktree, why: string, keep?: KeepWith) => {
  expect(await clear(made, keep)).toEqual({ kept: expect.stringContaining(why) });
  expect(existsSync(join(made.root, "first.txt"))).toBe(true);
  expect(git(repo, "worktree", "list")).toContain(basename(made.root));
};
const expectGoes = async (made: MadeWorktree, keep?: KeepWith) => {
  expect(await clear(made, keep)).toHaveProperty("cleared");
  expect(readdirSync(into)).toEqual([]);
  expect(git(repo, "worktree", "list").split("\n")).toHaveLength(1);
};
const targets = async () => ["refs/heads/main", (await hostBranch(repo))!.ref];
const landed = async (made: MadeWorktree) => isMerged(made.root, await targets());
const cleared = async (made: MadeWorktree) => { const result = await clear(made); if ("kept" in result) throw new Error(result.kept); return result.cleared; };

describe("where a new worktree starts", () => {
  it("starts from the newest code on the host", async () => {
    commit(colleague, "news.txt");
    git(colleague, "push", "-q");
    expect(await newestCode(repo)).toEqual({ commit: git(colleague, "rev-parse", "HEAD"), from: "host", hostReached: true, uncommitted: false });
  });

  it("starts from the folder when that has commits the host lacks, and says that edits stay out", async () => {
    commit(colleague, "news.txt");
    git(colleague, "push", "-q");
    const mine = commit(repo, "mine.txt");
    write(repo, "poem.txt", "edited\n");
    expect(await newestCode(repo)).toEqual({ commit: mine, from: "folder", hostReached: true, uncommitted: true });
  });

  it("goes on from a pushed branch as the host has it", async () => {
    git(repo, "checkout", "-qb", "roses");
    commit(repo, "roses.txt");
    git(repo, "push", "-qu", "origin", "roses");
    git(colleague, "fetch", "-q");
    git(colleague, "checkout", "-q", "roses");
    const newest = commit(colleague, "more-roses.txt");
    git(colleague, "push", "-q");
    expect(await newestCode(repo)).toMatchObject({ commit: newest, from: "host" });
  });

  it("starts from the folder when its commit differs only in indentation", async () => {
    commit(repo, "poem.txt", "  one\n  two\n  three\n");
    commit(colleague, "poem.txt", "one\n  two\n  three\n");
    git(colleague, "push", "-q");
    expect(await newestCode(repo)).toMatchObject({ commit: git(repo, "rev-parse", "HEAD"), from: "folder" });
  });

  it("starts from what it knows when the host cannot be reached, and from the folder without a host", async () => {
    git(repo, "remote", "set-head", "origin", "main");
    renameSync(host, `${host}.away`);
    expect(await newestCode(repo)).toMatchObject({ commit: git(repo, "rev-parse", "HEAD"), hostReached: false });
    git(repo, "remote", "remove", "origin");
    expect(await newestCode(repo)).toMatchObject({ commit: git(repo, "rev-parse", "HEAD"), from: "folder" });
  });
});

describe("where a new worktree starts in less common folders", () => {
  it("starts a fork from the project it was forked from", async () => {
    const fork = join(base, "fork.git");
    execFileSync("git", ["clone", "-q", "--bare", host, fork]);
    git(repo, "remote", "rename", "origin", "upstream");
    git(repo, "remote", "add", "origin", fork);
    const newest = commit(colleague, "news.txt");
    git(colleague, "push", "-q");
    expect(await newestCode(repo)).toMatchObject({ commit: newest, from: "host" });
  });

  it("starts from main when the folder still stands on a branch that was squashed into it", async () => {
    git(repo, "checkout", "-qb", "roses");
    commit(repo, "roses.txt");
    git(repo, "push", "-qu", "origin", "roses");
    git(colleague, "fetch", "-q");
    git(colleague, "merge", "-q", "--squash", "origin/roses");
    const newest = commit(colleague, "and-more.txt");
    git(colleague, "push", "-q", "origin", "main", ":roses");
    expect(await newestCode(repo)).toMatchObject({ commit: newest, from: "host" });
  });
});

describe("making one and taking it away again", () => {
  it("makes several at the same time, each on its own branch", async () => {
    const made = await Promise.all([make(), make(), make()]);
    expect(new Set(made.map(({ branch }) => branch)).size).toBe(3);
    expect(git(repo, "worktree", "list").split("\n")).toHaveLength(4);
  });

  it("takes a named branch when it stands at the commit, and refuses one that stands elsewhere", async () => {
    git(repo, "branch", "roses");
    const made = await makeWorktree({ repo, commit: "HEAD", into, branch: "roses" });
    expect(git(made.root, "branch", "--show-current")).toBe("roses");
    await undoWorktree(made);
    expect(existsSync(made.root)).toBe(false);
    expect(git(repo, "branch", "--list", "roses")).toContain("roses");
    commit(repo, "later.txt");
    await expect(makeWorktree({ repo, commit: "HEAD", into, branch: "roses" })).rejects.toThrow("stands at another commit");
  });

  it.skipIf(process.platform === "win32")("makes one although the project's own checkout hook fails", async () => {
    write(repo, ".git/hooks/post-checkout", "#!/bin/sh\nexit 1\n");
    chmodSync(join(repo, ".git", "hooks", "post-checkout"), 0o755);
    const made = await make();
    expect(git(made.root, "status", "--porcelain")).toBe("");
    await expectGoes(made);
  });

  it("leaves nothing of one that is undone", async () => {
    const made = await make();
    write(made.root, "half.txt", "half");
    await undoWorktree(made);
    expect(readdirSync(into)).toEqual([]);
    expect(git(repo, "branch", "--list", "tako/*")).toBe("");
  });
});

describe("the setup command", () => {
  it("runs in the new worktree and reaches the project's folder", async () => {
    write(repo, ".env", "KEY=1\n");
    const { root } = await make();
    expect(await runSetup('cp "$TAKO_PROJECT/.env" . && echo ready > done.txt', { root, project: repo })).toEqual({ ok: true });
    expect(readFileSync(join(root, ".env"), "utf8")).toBe("KEY=1\n");
    expect(existsSync(join(root, "done.txt"))).toBe(true);
  });

  it("says what went wrong", async () => {
    const { root } = await make();
    expect(await runSetup("echo no such package; exit 3", { root, project: repo })).toEqual({ ok: false, why: "exit code 3", output: "no such package" });
  });

  it("does not wait for a server the command leaves running, nor after a stop", async () => {
    const { root } = await make(), from = Date.now(), stop = new AbortController();
    expect(await runSetup("sleep 25 & echo hi", { root, project: repo })).toEqual({ ok: true });
    setTimeout(() => stop.abort(), 300);
    expect(await runSetup("sleep 25; echo hi", { root, project: repo, signal: stop.signal })).toMatchObject({ ok: false });
    expect(Date.now() - from).toBeLessThan(15_000);
  });
});

describe("whether its work is merged", () => {
  it("is not merged without commits of its own, nor with commits nobody took", async () => {
    const made = await make();
    expect(await nothingChanged(made, await targets())).toBe(true);
    expect(await landed(made)).toBe(false);
    commit(made.root, "fix.txt");
    expect(await nothingChanged(made, await targets())).toBe(false);
    expect(await landed(made)).toBe(false);
  });

  it("sees a merge in the project's folder and one at the host", async () => {
    const [here, there] = [await make(), await make()];
    commit(here.root, "here.txt");
    git(repo, "merge", "-q", "--no-ff", "-m", "merge", here.branch);
    expect(await landed(here)).toBe(true);
    commit(there.root, "there.txt");
    git(there.root, "push", "-q", "origin", there.branch);
    git(colleague, "fetch", "-q");
    git(colleague, "merge", "-q", "--no-ff", "-m", "merge", `origin/${there.branch}`);
    git(colleague, "push", "-q");
    expect(await landed(there)).toBe(true);
  });

  it("sees a squash and a rebase, also after main went on", async () => {
    const [squashed, rebased] = [await make(), await make()];
    for (const made of [squashed, rebased]) {
      commit(made.root, `${made === squashed ? "s" : "r"}1.txt`);
      commit(made.root, `${made === squashed ? "s" : "r"}2.txt`);
      git(made.root, "push", "-q", "origin", made.branch);
    }
    commit(colleague, "between.txt");
    git(colleague, "fetch", "-q");
    git(colleague, "merge", "-q", "--squash", `origin/${squashed.branch}`);
    git(colleague, "commit", "-qm", "squashed");
    git(colleague, "cherry-pick", `origin/${rebased.branch}~2..origin/${rebased.branch}`);
    commit(colleague, "s1.txt", "changed again\n");
    git(colleague, "push", "-q");
    expect(await landed(squashed)).toBe(true);
    expect(await landed(rebased)).toBe(true);
  });

  it("sees a squash beside a line that changed since, and a rebase after main was merged in", async () => {
    const [squashed, rebased] = [await make(), await make()];
    commit(squashed.root, "poem.txt", "one\ntwo\nthree\nfour\n");
    commit(repo, "poem.txt", "ONE\ntwo\nthree\n");
    git(repo, "merge", "-q", "--squash", squashed.branch);
    git(repo, "commit", "-qm", "squashed");
    expect(await landed(squashed)).toBe(true);
    const own = commit(rebased.root, "roses.txt");
    git(rebased.root, "merge", "-q", "-m", "take main", "main");
    commit(repo, "between.txt");
    git(repo, "cherry-pick", own);
    expect(await landed(rebased)).toBe(true);
  });

  it("sees a merge on a branch it was renamed to, and of a helper's work it took in", async () => {
    const [renamed, parent, helper] = [await make(), await make(), await make()];
    commit(renamed.root, "renamed.txt");
    git(renamed.root, "checkout", "-qb", "nice-name");
    commit(helper.root, "helper.txt");
    git(parent.root, "merge", "-q", helper.branch);
    expect(await landed(parent)).toBe(false);
    git(repo, "merge", "-q", "--no-ff", "-m", "merge", "nice-name");
    git(repo, "merge", "-q", "--no-ff", "-m", "merge", parent.branch);
    expect(await landed(renamed)).toBe(true);
    expect(await landed(parent)).toBe(true);
    expect(await nothingChanged(parent, await targets())).toBe(false);
  });

  it("is not merged when it only took main in", async () => {
    const made = await make();
    commit(repo, "news.txt");
    git(made.root, "merge", "-q", "main");
    expect(await landed(made)).toBe(false);
    expect(await nothingChanged(made, await targets())).toBe(true);
  });

  it("is not merged when only a part was taken, or when one more commit came after the merge", async () => {
    const [part, later] = [await make(), await make()];
    commit(part.root, "taken.txt");
    commit(part.root, "left.txt");
    git(repo, "cherry-pick", `${part.branch}~1`);
    expect(await landed(part)).toBe(false);
    commit(later.root, "merged.txt");
    git(repo, "merge", "-q", "--squash", later.branch);
    git(repo, "commit", "-qm", "squashed");
    expect(await landed(later)).toBe(true);
    commit(later.root, "after.txt");
    expect(await landed(later)).toBe(false);
  });

  it.skipIf(process.platform === "win32")("believes a merged pull request only for the very commit it merged", async () => {
    const made = await make();
    const head = commit(made.root, "poem.txt", "one\nchanged with a conflict\nthree\n");
    const bin = join(base, "bin");
    write(bin, "gh", `#!/bin/sh\necho ${head}\n`);
    chmodSync(join(bin, "gh"), 0o755);
    vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
    resetPathCache();
    expect(await landed(made)).toBe(true);
    commit(made.root, "after.txt");
    expect(await landed(made)).toBe(false);
  });
});

describe("clearing", () => {
  it("goes when all is committed, keeps the branch, and comes back on it", async () => {
    const made = await make();
    git(made.root, "checkout", "-qb", "fix/roses");
    const head = commit(made.root, "fix.txt");
    const result = await clear(made);
    expect(result).toEqual({ cleared: expect.objectContaining({ branch: "fix/roses", head }) });
    expect(readdirSync(into)).toEqual([]);
    expect(git(repo, "rev-parse", "fix/roses")).toBe(head);

    if (!("cleared" in result)) throw new Error("kept");
    await Promise.all([bringBack(result.cleared), bringBack(result.cleared)]);
    expect(git(made.root, "branch", "--show-current")).toBe("fix/roses");
    expect(readFileSync(join(made.root, "fix.txt"), "utf8")).toBe("fix.txt\n");
    await expectGoes(made);
  });

  it("comes back at its last commit when the branch was deleted, and beside a folder something else left there", async () => {
    const made = await make();
    const head = commit(made.root, "fix.txt");
    const gone = await cleared(made);
    git(repo, "branch", "-D", made.branch);
    write(made.root, "dist/late.js", "late");
    await bringBack(gone);
    expect(git(made.root, "rev-parse", "HEAD")).toBe(head);
    const found = readdirSync(into).find((name) => name.includes(".found-"))!;
    expect(readFileSync(join(into, found, "dist", "late.js"), "utf8")).toBe("late");
  });

  it.each<[string, string, (root: string) => void]>([
    ["an edited file", "poem.txt is not committed", (root) => write(root, "poem.txt", "edited\n")],
    ["a new file", "new.txt is not committed", (root) => write(root, "new.txt", "new\n")],
    ["a staged file", "new.txt is not committed", (root) => { write(root, "new.txt", "new\n"); git(root, "add", "new.txt"); }],
    ["a deleted file", "poem.txt is not committed", (root) => rmSync(join(root, "poem.txt"))],
    ["an .env of its own", ".env is only here", (root) => write(root, ".env", "KEY=changed\n")],
    ["an ignored folder with notes", "is only here", (root) => write(root, "notes/today.md", "remember\n")],
    ["an edit git was told to ignore", "not to look at poem.txt", (root) => { git(root, "update-index", "--assume-unchanged", "poem.txt"); write(root, "poem.txt", "hidden\n"); }],
    ["a commit on no branch", "on no branch", (root) => { git(root, "checkout", "-q", "--detach"); commit(root, "lost.txt"); }],
    ["a half-done merge", "half done", (root) => {
      git(root, "checkout", "-qb", `side-${Date.now()}`);
      commit(root, "poem.txt", "side\n");
      git(root, "checkout", "-q", "-");
      commit(root, "poem.txt", "other\n");
      try { git(root, "merge", "-"); } catch { git(root, "status"); }
    }],
    ["a lock", "locked", (root) => git(root, "worktree", "lock", root)],
    ["a log", "run.log is only here", (root) => { write(repo, ".git/info/exclude", "*.log\n"); write(root, "run.log", "results\n"); }],
    ["a repository of its own in the build output", "has work that is only here", (root) => { mkdirSync(join(root, "dist", "tool"), { recursive: true }); git(join(root, "dist", "tool"), "init", "-q"); }],
  ])("stays with %s", async (_, why, change) => {
    const made = await make();
    write(repo, ".env", "KEY=1\n");
    change(made.root);
    await expectStays(made, why);
  });

  it("goes with the project's own .env, installed packages and build output in it", async () => {
    const made = await make();
    write(repo, ".env", "KEY=1\n");
    write(made.root, ".env", "KEY=1\n");
    write(made.root, "node_modules/left/index.js", "x");
    write(made.root, "dist/app.js", "x");
    await expectGoes(made);
  });

  it("follows the choice of what keeps one", async () => {
    const made = await make();
    write(made.root, "dist/app.js", "x");
    await expectStays(made, "is only here", "any-file");
    write(made.root, "new.txt", "new\n");
    write(made.root, "poem.txt", "edited\n");
    await expectStays(made, "poem.txt is not committed", "tracked");
    git(made.root, "checkout", "--", "poem.txt");
    await expectGoes(made, "tracked");
  });

  it("stays when its thread goes on at the last moment", async () => {
    const made = await make();
    expect(await clear(made, "uncommitted", false)).toEqual({ kept: "its thread goes on" });
    expect(readdirSync(into)).toHaveLength(1);
    expect(git(made.root, "status", "--porcelain")).toBe("");
  });

  it("never touches a worktree Tako did not make, or a copy of one it did", async () => {
    const root = join(into, "theirs");
    mkdirSync(into);
    git(repo, "worktree", "add", "-q", "-b", "theirs", root);
    await expectStays({ repo, root, branch: "theirs", start: "", madeBranch: false }, "did not make it");
    const made = await make(), copy = `${made.root}-copy`;
    mkdirSync(copy);
    for (const name of [".git", "first.txt"]) writeFileSync(join(copy, name), readFileSync(join(made.root, name)));
    expect(await clear({ ...made, root: copy })).toEqual({ kept: "Tako did not make it" });
    expect(existsSync(join(copy, "first.txt"))).toBe(true);
  });

  it("does not follow a link out of it", async () => {
    const made = await make();
    write(repo, "node_modules/left/index.js", "real");
    symlinkSync(join(repo, "node_modules"), join(made.root, "node_modules"), "junction");
    symlinkSync(join(base, "nowhere"), join(made.root, "dist"), "junction");
    await expectGoes(made);
    expect(readFileSync(join(repo, "node_modules", "left", "index.js"), "utf8")).toBe("real");
  });

  it.each(["", "deep/er"])("stays while a program runs in it (%s)", async (sub) => {
    const made = await make();
    mkdirSync(join(made.root, sub), { recursive: true });
    const program = spawn(process.execPath, ["-e", "console.log('up'); setInterval(() => {}, 1000)"], { cwd: join(made.root, sub), stdio: ["ignore", "pipe", "ignore"] });
    await new Promise((up) => program.stdout.once("data", up));
    await expectStays(made, "program is still running");
    const closed = new Promise((done) => program.once("close", done));
    program.kill();
    await closed;
    await expectGoes(made);
  });

  it("goes after an amended commit and a rebase", async () => {
    const made = await make();
    commit(made.root, "one.txt");
    git(made.root, "commit", "-q", "--amend", "-m", "better");
    commit(made.root, "two.txt");
    commit(repo, "main-went-on.txt");
    git(made.root, "rebase", "-q", "main");
    commit(repo, "main-went-further.txt");
    git(made.root, "rebase", "-q", "main");
    await expectGoes(made);
  });

  it("keeps a commit that was left behind on no branch", async () => {
    const made = await make();
    git(made.root, "checkout", "-q", "--detach");
    const left = commit(made.root, "left.txt");
    git(made.root, "checkout", "-q", "-");
    await expectGoes(made);
    expect(git(repo, "for-each-ref", "--contains", left)).toContain(basename(made.root));
  });

  it("goes with a repository in it that has nothing of its own", async () => {
    const made = await make();
    execFileSync("git", ["clone", "-q", host, join(made.root, "dist", "tool")]);
    await expectGoes(made);
    const other = await make();
    execFileSync("git", ["clone", "-q", host, join(other.root, "dist", "tool")]);
    commit(join(other.root, "dist", "tool"), "own.txt");
    await expectStays(other, "has work that is only here");
  });

  it("goes after git threw its old history away", async () => {
    const made = await make();
    commit(made.root, "fix.txt");
    git(repo, "merge", "-q", "--no-ff", "-m", "merge", made.branch);
    git(repo, "reflog", "expire", "--expire=all", "--all");
    expect(await landed(made)).toBe(true);
    await expectGoes(made);
  });

  it("goes with a clean submodule, and stays when that has work of its own", async () => {
    git(repo, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", host, "lib");
    git(repo, "commit", "-qm", "lib");
    const [clean, worked] = [await make(), await make()];
    for (const { root } of [clean, worked]) git(root, "-c", "protocol.file.allow=always", "submodule", "--quiet", "update", "--init");
    commit(join(worked.root, "lib"), "own.txt");
    git(worked.root, "commit", "-qam", "newer lib");
    await expectStays(worked, "has work that is only here");
    expect(await clear(clean)).toHaveProperty("cleared");
    expect(existsSync(clean.root)).toBe(false);
  });

  it("stays when a repository in it has its own .env", async () => {
    const made = await make();
    execFileSync("git", ["clone", "-q", host, join(made.root, "dist", "tool")]);
    write(made.root, "dist/tool/.env", "KEY=1\n");
    await expectStays(made, "has work that is only here");
  });

  it.skipIf(process.platform !== "linux").for([["it", ""], ["the folder around it", ".."]] as const)("stays while a container has %s mounted", async ([, up], test) => {
    const made = await make(), shown = join(base, "shown"), inside = join(shown, up ? basename(made.root) : "");
    mkdirSync(shown);
    const program = spawn("unshare", ["-rm", "sh", "-c", 'mount --bind "$FROM" "$TO" && cd "$INSIDE" && echo up && exec sleep 60', "sh"], { cwd: base, env: { ...process.env, FROM: join(made.root, up), TO: shown, INSIDE: inside }, stdio: ["ignore", "pipe", "ignore"] });
    const closed = new Promise<false>((done) => program.once("close", () => done(false)));
    if (!await Promise.race([closed, new Promise<true>((up) => program.stdout.once("data", () => up(true)))])) return test.skip("this computer allows no namespaces");
    await expectStays(made, "program is still running");
    program.kill();
    await closed;
    await expectGoes(made);
  });

  it("stays while a program from it runs elsewhere", async () => {
    const made = await make();
    write(made.root, "dist/server.js", "console.log('up'); setInterval(() => {}, 1000);");
    const program = spawn(process.execPath, [join(made.root, "dist", "server.js")], { cwd: base, stdio: ["ignore", "pipe", "ignore"] });
    await new Promise((up) => program.stdout.once("data", up));
    await expectStays(made, "program is still running");
    const closed = new Promise((done) => program.once("close", done));
    program.kill();
    await closed;
  });

  it.skipIf(process.platform === "win32")("goes with a folder nobody may write to", async () => {
    const made = await make();
    write(made.root, "dist/locked/app.js", "x");
    chmodSync(join(made.root, "dist", "locked"), 0o500);
    await expectGoes(made);
  });

  it("comes back on a branch of its own when the person has its branch open", async () => {
    const made = await make();
    const head = commit(made.root, "fix.txt");
    const gone = await cleared(made);
    git(repo, "checkout", "-q", made.branch);
    const back = await bringBack(gone);
    expect(back.branch).not.toBe(made.branch);
    expect(git(back.root, "rev-parse", back.branch)).toBe(head);
  });

  it("comes back whole after git was stopped halfway through bringing it back", async () => {
    const made = await make();
    commit(made.root, "fix.txt");
    const gone = await cleared(made);
    git(repo, "worktree", "add", "-q", "--lock", made.root, made.branch);
    rmSync(join(made.root, "poem.txt"));
    await bringBack(gone);
    expect(git(made.root, "status", "--porcelain")).toBe("");
    expect(existsSync(join(made.root, "poem.txt"))).toBe(true);
    git(repo, "worktree", "prune");
  });

  it("is whole again after Tako stopped while clearing it, also when something wrote there since", async () => {
    const made = await make();
    commit(made.root, "fix.txt");
    const script = `import { clearWorktree } from ${JSON.stringify(new URL("./clear.ts", import.meta.url).href)}; await clearWorktree(JSON.parse(process.env.MADE), "uncommitted", () => process.exit(7));`;
    const stopped = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: "ignore", env: { ...process.env, MADE: JSON.stringify(made) } });
    expect(await new Promise((done) => stopped.once("close", done))).toBe(7);
    expect(existsSync(join(made.root, "fix.txt"))).toBe(false);
    write(made.root, "dist/late.js", "late");
    await finishStopped(into);
    expect(existsSync(join(made.root, "fix.txt"))).toBe(true);
    expect(git(made.root, "status", "--porcelain")).toBe("");
    expect(await clear(made)).toHaveProperty("cleared");
  });
});
