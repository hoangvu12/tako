import { commitAt, git, LONG_GIT_MS, mainCheckout } from "./git.ts";

export interface HostBranch { remote: string; branch: string; ref: string; commit: string; reached: boolean }

const running = new Map<string, Promise<unknown>>();

function once<T>(key: string, ask: () => Promise<T>): Promise<T> {
  const asked = running.get(key) as Promise<T> | undefined;
  if (asked) return asked;
  const answer = ask().finally(() => running.delete(key));
  running.set(key, answer);
  return answer;
}

export async function hostBranch(folder: string): Promise<HostBranch | undefined> {
  const repo = await mainCheckout(folder);
  return once(repo, () => askHost(repo));
}

async function askHost(repo: string): Promise<HostBranch | undefined> {
  const remotes = (await git(repo, ["remote"])).split("\n").filter(Boolean);
  const usual = ["upstream", "origin"].filter((name) => remotes.includes(name));
  let known: HostBranch | undefined;
  for (const remote of usual.length ? usual : remotes.slice(0, 1)) {
    const found = await askRemote(repo, remote);
    if (found?.reached) return found;
    known ??= found;
  }
  return known;
}

async function askRemote(repo: string, remote: string): Promise<HostBranch | undefined> {
  const said = await git(repo, ["ls-remote", "--symref", remote, "HEAD"], { timeoutMs: 30_000 }).catch(() => "");
  const branch = /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(said)?.[1]
    ?? (await git(repo, ["symbolic-ref", "--quiet", `refs/remotes/${remote}/HEAD`]).catch(() => "")).slice(`refs/remotes/${remote}/`.length);
  if (!branch) return undefined;
  const reached = said !== "" && await fetchBranch(repo, remote, branch);
  const ref = `refs/remotes/${remote}/${branch}`, commit = await commitAt(repo, ref);
  return commit ? { remote, branch, ref, commit, reached } : undefined;
}

export async function fetchBranch(folder: string, remote: string, branch: string): Promise<boolean> {
  const repo = await mainCheckout(folder);
  return once(`${repo}\n${remote}\n${branch}`, () =>
    git(repo, ["fetch", "--quiet", remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`], { timeoutMs: LONG_GIT_MS }).then(() => true, () => false));
}
