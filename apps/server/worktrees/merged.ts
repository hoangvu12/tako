import { commitAt, git, gitAgrees, output } from "./git.ts";

const MADE_HERE = /^(?:commit|cherry-pick|revert|am)\b|: Merge made\b/;
const TOOK_IN = /^merge ([^:]+): Fast-forward/;

async function workedHere(root: string, targets: readonly string[]): Promise<boolean> {
  const branch = await git(root, ["symbolic-ref", "--quiet", "HEAD"]).catch(() => "HEAD");
  const done = (await Promise.all(["HEAD", branch].map((name) => git(root, ["log", "-g", "--format=%gs", name])))).join("\n").split("\n").filter(Boolean);
  if (!done.length) return true;
  const isTarget = (name: string) => targets.some((target) => target === name || target.replace(/^refs\/(?:heads|remotes)\//, "") === name);
  return done.some((step) => MADE_HERE.test(step) || !isTarget(TOOK_IN.exec(step)?.[1] ?? targets[0]!));
}

export async function nothingChanged({ root, start }: { root: string; start: string }, targets: readonly string[]): Promise<boolean> {
  if (await commitAt(root, "HEAD") === start) return true;
  if (await workedHere(root, targets)) return false;
  for (const target of targets) if (await commitAt(root, target) && await contains(root, target)) return true;
  return false;
}

export async function isMerged(root: string, targets: readonly string[]): Promise<boolean> {
  if (!await workedHere(root, targets)) return false;
  for (const target of targets) if (await commitAt(root, target) && await holdsWork(root, target)) return true;
  return pullRequestMerged(root);
}

const contains = (folder: string, target: string) => gitAgrees(folder, ["merge-base", "--is-ancestor", "HEAD", target]);

const forkOf = (folder: string, target: string) => git(folder, ["merge-base", target, "HEAD"]).catch(() => "");

async function onlyEmptyCommits(folder: string, target: string): Promise<boolean> {
  const fork = await forkOf(folder, target);
  return fork !== "" && gitAgrees(folder, ["diff", "--quiet", fork, "HEAD"]);
}

async function holdsWork(folder: string, target: string): Promise<boolean> {
  if (await addsNothing(folder, target)) return true;
  const fork = await forkOf(folder, target);
  if (!fork || await onlyEmptyCommits(folder, target)) return false;
  if ((await git(folder, ["rev-list", "--max-count=1", "--cherry-pick", "--right-only", `${target}...HEAD`])) === "") return true;
  return holdsSquashed(folder, target, fork);
}

export async function addsNothing(folder: string, target: string): Promise<boolean> {
  if (await contains(folder, target)) return true;
  if (await onlyEmptyCommits(folder, target)) return false;
  const together = await git(folder, ["merge-tree", "--write-tree", target, "HEAD"]).catch(() => "");
  return together === await git(folder, ["rev-parse", `${target}^{tree}`]);
}

async function holdsSquashed(folder: string, target: string, fork: string): Promise<boolean> {
  const who = { GIT_AUTHOR_NAME: "tako", GIT_AUTHOR_EMAIL: "tako", GIT_COMMITTER_NAME: "tako", GIT_COMMITTER_EMAIL: "tako" };
  const squashed = await git(folder, ["commit-tree", "HEAD^{tree}", "-p", fork, "-m", "squashed"], { env: who });
  return (await git(folder, ["cherry", target, squashed])).startsWith("-");
}

async function pullRequestMerged(root: string): Promise<boolean> {
  const branch = await git(root, ["branch", "--show-current"]);
  const head = await commitAt(root, "HEAD");
  let merged: string;
  try {
    merged = await output("gh", ["pr", "list", "--head", branch, "--state", "merged", "--json", "headRefOid", "--jq", ".[].headRefOid"], { cwd: root, timeoutMs: 30_000, env: { GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" } });
  } catch {
    return false;
  }
  return merged.split(/\r?\n/).includes(head!);
}
