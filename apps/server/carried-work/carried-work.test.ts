import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { commitsToOffer, branchesOf, packBranches, packProject, packWork } from "./pack.ts";
import { commitsHeld, unpackBranches, unpackProject, unpackWork } from "./unpack.ts";

let root: string, here: string, there: string, file: string;
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=Someone", "-c", "user.email=someone@example.com", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const write = (cwd: string, name: string, text: string) => writeFileSync(join(cwd, name), text);
const commit = (cwd: string, name: string, text: string) => { write(cwd, name, text); git(cwd, "add", name); git(cwd, "commit", "-qm", `Change ${name}`); return git(cwd, "rev-parse", "HEAD"); };
const read = (cwd: string, name: string) => readFileSync(join(cwd, name), "utf8").replaceAll("\r\n", "\n");
const status = (cwd: string) => git(cwd, "status", "--porcelain").split("\n").map((line) => line.trim()).sort();

const pack = async () => packWork({ cwd: here, held: await commitsHeld(there, await commitsToOffer(here)), file, tmp: root });
const move = async () => unpackWork({ repo: there, file, work: await pack(), into: join(root, "worktrees") });

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "carried-work-")));
  [here, there, file] = [join(root, "here"), join(root, "there"), join(root, "work.bundle")];
  mkdirSync(here);
  git(here, "init", "-q", "-b", "main");
  write(here, ".gitignore", ".env\nnode_modules/\n");
  git(here, "add", ".gitignore");
  commit(here, "app.txt", "one\n");
  commit(here, "old.txt", "old\n");
  git(root, "clone", "-q", here, there);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("brings commits, staged and unstaged changes, new and deleted files, and changes nothing where they came from", async () => {
  git(here, "switch", "-qc", "fix");
  const tip = commit(here, "app.txt", "two\n");
  write(here, "app.txt", "staged\n");
  git(here, "add", "app.txt");
  write(here, "app.txt", "unstaged\n");
  write(here, "new file.txt", "new\n");
  rmSync(join(here, "old.txt"));
  const before = [status(here), git(here, "count-objects"), git(here, "for-each-ref")];
  const { worktree: { root: arrived } } = await move();
  expect(git(arrived, "rev-parse", "HEAD")).toBe(tip);
  expect(git(arrived, "branch", "--show-current")).toBe("fix");
  expect(read(arrived, "app.txt")).toBe("unstaged\n");
  expect(git(arrived, "show", ":app.txt")).toBe("staged");
  expect(read(arrived, "new file.txt")).toBe("new\n");
  expect(existsSync(join(arrived, "old.txt"))).toBe(false);
  expect(status(arrived)).toEqual(status(here));
  expect([status(here), git(here, "count-objects"), git(here, "for-each-ref")]).toEqual(before);
  expect(git(there, "for-each-ref", "refs/tako")).toBe("");
});

it.skipIf(process.platform === "win32")("comes back from a computer with Git for Windows with only the edited lines changed, and its scripts still run", async () => {
  git(there, "config", "core.autocrlf", "true");
  git(there, "config", "core.fileMode", "false");
  const script = (name: string, text: string) => { write(here, name, text); chmodSync(join(here, name), 0o755); };
  script("kept.sh", "#!/bin/sh\necho kept\n");
  commit(here, "kept.sh", "#!/bin/sh\necho kept\n");
  commit(here, "now-runs.sh", "#!/bin/sh\necho now\n");
  commit(here, "app.txt", "one\ntwo\nthree\n");
  git(there, "pull", "-q", here, "main");
  chmodSync(join(here, "now-runs.sh"), 0o755);
  script("new.sh", "#!/bin/sh\necho new\n");
  write(here, "new.bat", "@echo off\r\necho new\r\n");

  const { worktree: { root: away } } = await move();
  expect(status(away)).toEqual(["?? new.bat", "?? new.sh"]);
  expect(readFileSync(join(away, "app.txt"), "utf8")).toBe("one\r\ntwo\r\nthree\r\n");
  write(away, "app.txt", "one\r\n2\r\nthree\r\n");
  write(away, "new.sh", "#!/bin/sh\r\necho newer\r\n");

  const back = await packWork({ cwd: away, held: await commitsHeld(here, await commitsToOffer(away)), file, tmp: root });
  const { worktree: { root: home } } = await unpackWork({ repo: here, file, work: back, into: join(root, "home") });
  expect(git(home, "diff", "--numstat").split("\n")).toEqual(["1\t1\tapp.txt", "0\t0\tnow-runs.sh"]);
  expect(["kept.sh", "now-runs.sh", "new.sh"].map((name) => execFileSync(join(home, name), { encoding: "utf8" }))).toEqual(["kept\n", "now\n", "newer\n"]);
  expect(readFileSync(join(home, "new.bat"), "utf8")).toBe("@echo off\r\necho new\r\n");
});

it("leaves .env files behind and names them, ignored or not", async () => {
  write(here, ".env", "KEY=1\n");
  write(here, ".env.local", "KEY=2\n");
  write(here, ".env.example", "KEY=\n");
  const work = await pack();
  const { worktree: { root: arrived } } = await unpackWork({ repo: there, file, work, into: join(root, "worktrees") });
  expect(work.leftBehind.sort()).toEqual([".env", ".env.local"]);
  expect(readdirSync(arrived).filter((name) => name.startsWith(".env"))).toEqual([".env.example"]);
});

it("brings edits to files git was told not to look at", async () => {
  git(here, "update-index", "--skip-worktree", "app.txt");
  git(here, "update-index", "--assume-unchanged", "old.txt");
  write(here, "app.txt", "my own\n");
  write(here, "old.txt", "mine too\n");
  const { worktree: { root: arrived } } = await move();
  expect(read(arrived, "app.txt")).toBe("my own\n");
  expect(read(arrived, "old.txt")).toBe("mine too\n");
  expect(git(here, "ls-files", "-v", "app.txt")).toBe("S app.txt");
});

it("notices an edit made in the same moment as the last commit", async () => {
  commit(here, "app.txt", "aaa\n");
  write(here, "app.txt", "bbb\n");
  const { worktree: { root: arrived } } = await move();
  expect(read(arrived, "app.txt")).toBe("bbb\n");
});

it("moves work on a branch that is checked out there onto a branch of its own", async () => {
  const tip = commit(here, "app.txt", "two\n"), mainThere = git(there, "rev-parse", "main");
  const { worktree: { root: arrived } } = await move();
  expect(git(arrived, "rev-parse", "HEAD")).toBe(tip);
  expect(git(arrived, "branch", "--show-current")).toMatch(/^tako\//);
  expect(git(there, "rev-parse", "main")).toBe(mainThere);
});

it("refuses when the branch there has commits this one lacks, and leaves that branch alone", async () => {
  git(here, "switch", "-qc", "fix");
  commit(here, "app.txt", "two\n");
  git(there, "switch", "-qc", "fix");
  const theirs = commit(there, "app.txt", "theirs\n");
  git(there, "switch", "-q", "main");
  await expect(move()).rejects.toThrow("has commits this one lacks");
  expect(git(there, "rev-parse", "fix")).toBe(theirs);
});

it("puts everything back there when the worktree can't be filled", async () => {
  git(here, "switch", "-qc", "fix");
  git(there, "branch", "fix");
  commit(here, "app.txt", "two\n");
  const work = await pack(), before = git(there, "for-each-ref");
  await expect(unpackWork({ repo: there, file, work: { ...work, files: "0".repeat(40) }, into: join(root, "worktrees") })).rejects.toThrow();
  expect(git(there, "for-each-ref")).toBe(before);
  expect(git(there, "worktree", "list").split("\n")).toHaveLength(1);
});

it("takes arrived work away again completely when a later step fails", async () => {
  git(here, "switch", "-qc", "fix");
  git(there, "branch", "fix");
  commit(here, "app.txt", "two\n");
  write(here, "new.txt", "new\n");
  const before = git(there, "for-each-ref");
  const { worktree, undo } = await move();
  await undo();
  expect(existsSync(worktree.root)).toBe(false);
  expect(git(there, "for-each-ref")).toBe(before);
  expect(git(there, "worktree", "list").split("\n")).toHaveLength(1);
});

it("refuses in the middle of a merge", async () => {
  git(here, "switch", "-qc", "other");
  commit(here, "app.txt", "other\n");
  git(here, "switch", "-q", "main");
  commit(here, "app.txt", "main\n");
  expect(() => git(here, "merge", "other")).toThrow();
  await expect(pack()).rejects.toThrow("in the middle of a merge");
});

it("refuses a repository of its own inside the project, whose files would stay behind", async () => {
  git(here, "init", "-q", "inner");
  commit(join(here, "inner"), "a.txt", "a\n");
  await expect(pack()).rejects.toThrow("repositories of their own: inner");
});

it("sends a whole project with its branches and tags, and its uncommitted changes stay", async () => {
  git(here, "branch", "side");
  git(here, "tag", "v1");
  write(here, "app.txt", "not committed\n");
  const folder = join(root, "arrived");
  await unpackProject({ file, unfinished: join(root, "unfinished"), folder, ...await packProject(here, file), cloneUrl: "https://git.example.com/acme/shop.git" });
  expect(read(folder, "app.txt")).toBe("one\n");
  expect(git(folder, "branch", "--format=%(refname:short)").split("\n")).toEqual(["main", "side"]);
  expect(git(folder, "tag")).toBe("v1");
  expect(git(folder, "remote", "get-url", "origin")).toBe("https://git.example.com/acme/shop.git");
  expect(status(folder)).toEqual([""]);
});

it("sends a project that stands on a commit without a branch", async () => {
  git(here, "checkout", "-q", "--detach");
  const tip = commit(here, "app.txt", "loose\n"), folder = join(root, "arrived");
  await unpackProject({ file, unfinished: join(root, "unfinished"), folder, ...await packProject(here, file) });
  expect(git(folder, "rev-parse", "HEAD")).toBe(tip);
  expect(read(folder, "app.txt")).toBe("loose\n");
});

it("does not write over a folder that holds something", async () => {
  await expect(unpackProject({ file, unfinished: join(root, "unfinished"), folder: there, ...await packProject(here, file) })).rejects.toThrow("already holds something else");
  expect(read(there, "app.txt")).toBe("one\n");
});

it("brings a finished branch back, beside one of the same name that went another way", async () => {
  git(here, "switch", "-qc", "fix");
  const bring = async () => {
    const sent = await packBranches({ cwd: here, branches: (await branchesOf(here)).filter(({ branch }) => branch === "fix"), held: await commitsHeld(there, await commitsToOffer(here)), file });
    return (await unpackBranches({ repo: there, file, branches: sent })).map(({ branch }) => branch);
  };
  expect(await bring()).toEqual([]);
  const tip = commit(here, "app.txt", "fixed\n");
  expect(await bring()).toEqual(["fix"]);
  expect(git(there, "rev-parse", "fix")).toBe(tip);
  git(there, "switch", "-q", "fix");
  const next = commit(here, "app.txt", "fixed again\n");
  const [second] = await bring();
  expect(second).not.toBe("fix");
  expect(git(there, "rev-parse", second!)).toBe(next);
  expect(git(there, "rev-parse", "fix")).toBe(tip);
});
