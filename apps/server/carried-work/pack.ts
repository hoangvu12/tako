import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { z } from "zod";

import { gitLine, gitRecords, runGit } from "./run-git.ts";

export const MOVED_WORK_MAX_BYTES = 50 * 1024 * 1024;
export const COMMITS_OFFERED = 5_000;
export const WORK_REF = "refs/carried/work";
export const ARRIVED_WORK = "refs/worktree/tako-arrived";
const PLAIN_FILE = "100644", NOTHING = "000000";

const commit = z.string().regex(/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u);
export const carriedWork = z.object({ branch: z.string().nullable(), tip: commit, staged: commit, files: commit, leftBehind: z.array(z.string()) });
export type CarriedWork = z.infer<typeof carriedWork>;

export class CannotCarry extends Error {}

const IDENTITY = { GIT_AUTHOR_NAME: "Tako", GIT_AUTHOR_EMAIL: "tako@localhost", GIT_COMMITTER_NAME: "Tako", GIT_COMMITTER_EMAIL: "tako@localhost" };
const UNFINISHED = { MERGE_HEAD: "a merge", "rebase-merge": "a rebase", "rebase-apply": "a rebase", CHERRY_PICK_HEAD: "a cherry-pick", REVERT_HEAD: "a revert" };
const SAMPLE_ENV = /\.(?:example|sample|template|dist)$/iu;

const isEnvFile = (path: string) => !path.endsWith("/") && /^\.env(?:\..+)?$/iu.test(posix.basename(path)) && !SAMPLE_ENV.test(path);
const gitPath = (cwd: string, name: string) => gitLine(cwd, ["rev-parse", "--path-format=absolute", "--git-path", name]);

export async function commitsToOffer(cwd: string): Promise<string[]> {
  const tips = (await branchesOf(cwd)).map(({ tip }) => tip);
  const newest = (await runGit(cwd, ["rev-list", `--max-count=${COMMITS_OFFERED}`, "HEAD", "--branches", "--remotes"])).split("\n").filter(Boolean);
  return [...new Set([...tips, ...newest])].slice(0, COMMITS_OFFERED);
}

const envFilesAmong = async (cwd: string, which: readonly string[]) => (await gitRecords(cwd, ["ls-files", "--others", ...which, "--exclude-standard", "--full-name", "-z", "--", ":/"])).filter(isEnvFile);
const ignoredEnvFiles = (cwd: string) => envFilesAmong(cwd, ["--ignored", "--directory"]);
const newEnvFiles = (cwd: string) => envFilesAmong(cwd, []);
export const envFilesIn = async (cwd: string): Promise<string[]> => [...await newEnvFiles(cwd), ...await ignoredEnvFiles(cwd)];

async function refuseUnfinished(cwd: string): Promise<void> {
  for (const [name, what] of Object.entries(UNFINISHED)) {
    if (existsSync(await gitPath(cwd, name))) throw new CannotCarry(`The project is in the middle of ${what}. Finish or abort it first.`);
  }
  const conflicts = await gitRecords(cwd, ["diff", "--name-only", "--diff-filter=U", "-z"]);
  if (conflicts.length) throw new CannotCarry(`These files have merge conflicts: ${conflicts.join(", ")}. Resolve them first.`);
}

async function refuseChangedSubmodules(cwd: string): Promise<void> {
  const changed = (await gitRecords(cwd, ["status", "--porcelain=v2", "-z", "--ignore-submodules=none", "--untracked-files=no", "--no-renames"]))
    .map((record) => record.split(" ")).filter(([kind, , submodule]) => kind === "1" && /^S.*[CMU]/u.test(submodule!)).map((fields) => fields.slice(8).join(" "));
  if (changed.length) throw new CannotCarry(`These submodules have changes of their own: ${changed.join(", ")}. Commit and push them there, and commit the new version here.`);
}

async function refuseBigFileContents(cwd: string, paths: readonly string[]): Promise<void> {
  if (!paths.length) return;
  const answers = await gitRecords(cwd, ["check-attr", "-z", "--stdin", "filter"], { stdin: `${paths.join("\0")}\0` });
  const kept = paths.filter((_path, index) => answers[index * 3 + 2] === "lfs");
  if (kept.length) throw new CannotCarry(`These files are kept with Git LFS and their contents can't go along: ${kept.slice(0, 10).join(", ")}. Push them first.`);
}

async function filesTouched(repo: string, tips: readonly string[], held: readonly string[]): Promise<string[]> {
  const listed = await runGit(repo, ["log", "--name-only", "--format=", "-z", "--no-renames", "--diff-filter=d", "--stdin"], { stdin: [...tips, ...held.map((one) => `^${one}`)].join("\n") });
  return [...new Set(listed.split(/[\0\n]/u).filter(Boolean))];
}

async function refuseShallow(cwd: string): Promise<void> {
  if (await gitLine(cwd, ["rev-parse", "--is-shallow-repository"]) === "true") throw new CannotCarry("This copy of the project holds only its newest commits. Run git fetch --unshallow first.");
}

async function besideRepository<T>(cwd: string, tmp: string, work: (scratch: string) => Promise<T>): Promise<T> {
  const holder = mkdtempSync(join(tmp, "carried-"));
  const scratch = join(holder, "scratch.git");
  try {
    await runGit(cwd, ["init", "--quiet", "--bare", `--object-format=${await gitLine(cwd, ["rev-parse", "--show-object-format"])}`, scratch]);
    writeFileSync(join(scratch, "objects", "info", "alternates"), `${await gitPath(cwd, "objects")}\n`);
    return await work(scratch);
  } finally {
    rmSync(holder, { recursive: true, force: true });
  }
}

async function lookAtEveryFile(cwd: string, env: Record<string, string>): Promise<void> {
  const root = await gitLine(cwd, ["rev-parse", "--show-toplevel"]);
  const unwatched = (await gitRecords(cwd, ["ls-files", "-v", "-z", "--full-name", "--", ":/"], { env })).filter((record) => /^[a-zS] /u.test(record)).map((record) => record.slice(2)).filter((path) => existsSync(join(root, path)));
  if (!unwatched.length) return;
  for (const flag of ["--no-skip-worktree", "--no-assume-unchanged"]) await runGit(root, ["update-index", flag, "-z", "--stdin"], { env, stdin: `${unwatched.join("\0")}\0` });
}

async function restoreLostKinds(cwd: string, env: Record<string, string>): Promise<void> {
  const arrived = await gitLine(cwd, ["for-each-ref", "--format=%(objectname)", ARRIVED_WORK]);
  if (!arrived) return;
  const records = await gitRecords(cwd, ["diff-index", "--cached", "-R", "-z", "--no-renames", "--diff-filter=d", arrived], { env });
  const lost = records.flatMap((record, at) => {
    if (at % 2) return [];
    const [here, there, , blob] = record.slice(1).split(" ");
    return here === NOTHING || there !== PLAIN_FILE ? [`${there} ${blob}\t${records[at + 1]}\0`] : [];
  });
  if (lost.length) await runGit(cwd, ["update-index", "-z", "--index-info"], { env, stdin: lost.join("") });
}

async function savedState(cwd: string, scratch: string, tip: string): Promise<Pick<CarriedWork, "staged" | "files" | "leftBehind">> {
  const index = join(scratch, "carried-index");
  const own = await gitPath(cwd, "index");
  if (existsSync(own)) {
    const { atime, mtime } = statSync(own);
    copyFileSync(own, index);
    utimesSync(index, atime, new Date(mtime.getTime() - 1_000));
  }
  const env = { GIT_INDEX_FILE: index, GIT_OBJECT_DIRECTORY: join(scratch, "objects"), ...IDENTITY };
  const commitOf = async (parent: string, message: string) => gitLine(cwd, ["commit-tree", await gitLine(cwd, ["write-tree"], { env }), "-p", parent, "-m", message], { env });
  const staged = await commitOf(tip, "Staged changes");
  await lookAtEveryFile(cwd, env);
  await restoreLostKinds(cwd, env);
  const envFiles = await newEnvFiles(cwd);
  await runGit(cwd, ["add", "--all", "--", ":/", ...envFiles.map((path) => `:(top,exclude,literal)${path}`)], { env });
  const files = await commitOf(staged, "Changes not committed yet");
  const added = (await gitRecords(cwd, ["diff-tree", "-r", "-z", "--raw", "--no-renames", tip, files], { env }));
  const repositories = added.filter((_record, at) => at % 2 === 1 && added[at - 1]!.split(" ")[1] === "160000");
  if (repositories.length) throw new CannotCarry(`These folders are repositories of their own: ${repositories.join(", ")}. Move them out of the project or commit them as submodules first.`);
  return { staged, files, leftBehind: [...envFiles, ...await ignoredEnvFiles(cwd)] };
}

async function bundle(scratch: string, file: string, held: readonly string[], refs: readonly string[]): Promise<void> {
  await runGit(scratch, ["bundle", "create", "--quiet", file, "--stdin"], { stdin: [...refs, ...held.map((one) => `^${one}`)].join("\n") });
}

export async function packWork({ cwd, held, file, tmp }: { cwd: string; held: readonly string[]; file: string; tmp: string }): Promise<CarriedWork> {
  await refuseUnfinished(cwd);
  await refuseChangedSubmodules(cwd);
  if (!held.length) await refuseShallow(cwd);
  const tip = await gitLine(cwd, ["rev-parse", "--verify", "HEAD^{commit}"]);
  const branch = await gitLine(cwd, ["branch", "--show-current"]) || null;
  return besideRepository(cwd, tmp, async (scratch) => {
    const state = await savedState(cwd, scratch, tip);
    await runGit(scratch, ["update-ref", WORK_REF, state.files]);
    await refuseBigFileContents(cwd, await filesTouched(scratch, [state.files], held));
    await bundle(scratch, file, held, [WORK_REF]);
    const { size } = statSync(file);
    if (size > MOVED_WORK_MAX_BYTES) {
      rmSync(file, { force: true });
      throw new CannotCarry(`The work the other computer doesn't have yet is ${Math.ceil(size / 1024 / 1024)} MB, and ${MOVED_WORK_MAX_BYTES / 1024 / 1024} MB can go along. Push the branch first, or remove large new files.`);
    }
    return { branch, tip, ...state };
  });
}

export type Branch = { branch: string; tip: string };

export async function branchesOf(repo: string): Promise<Branch[]> {
  return (await runGit(repo, ["for-each-ref", "--format=%(objectname) %(refname)", "refs/heads"])).split("\n").filter(Boolean)
    .map((line) => ({ tip: line.slice(0, line.indexOf(" ")), branch: line.slice(line.indexOf(" ") + " refs/heads/".length) }));
}

export async function notHeld(repo: string, commit: string, held: readonly string[]): Promise<boolean> {
  return await runGit(repo, ["rev-list", "--max-count=1", "--stdin"], { stdin: [commit, ...held.map((one) => `^${one}`)].join("\n") }) !== "";
}

export async function packBranches({ cwd, branches, held, file }: { cwd: string; branches: readonly Branch[]; held: readonly string[]; file: string }): Promise<Branch[]> {
  const going: Branch[] = [];
  for (const one of branches) if (await notHeld(cwd, one.tip, held)) going.push(one);
  if (!going.length) return [];
  await refuseBigFileContents(cwd, await filesTouched(cwd, going.map(({ tip }) => tip), held));
  await bundle(cwd, file, held, going.map(({ branch }) => `refs/heads/${branch}`));
  return going;
}

export async function packProject(cwd: string, file: string): Promise<{ branch: string | null }> {
  await refuseShallow(cwd);
  await refuseBigFileContents(cwd, await gitRecords(cwd, ["ls-files", "-z", "--full-name", "--", ":/"]));
  await runGit(cwd, ["bundle", "create", "--quiet", file, "HEAD", "--branches", "--tags"]);
  return { branch: await gitLine(cwd, ["branch", "--show-current"]) || null };
}
