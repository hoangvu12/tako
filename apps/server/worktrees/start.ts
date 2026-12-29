import { commitAt, git, gitAgrees } from "./git.ts";
import { fetchBranch, hostBranch } from "./host.ts";
import { addsNothing } from "./merged.ts";

export interface NewestCode { commit: string; from: "host" | "folder"; hostReached: boolean; uncommitted: boolean }

export async function newestCode(folder: string): Promise<NewestCode | undefined> {
  const head = await commitAt(folder, "HEAD");
  if (!head) return undefined;
  const uncommitted = (await git(folder, ["status", "--porcelain", "--untracked-files=normal"])) !== "";
  const host = await hostBranch(folder);
  if (!host) return { commit: head, from: "folder", hostReached: false, uncommitted };
  if (await addsNothing(folder, host.ref)) return { commit: host.commit, from: "host", hostReached: host.reached, uncommitted };
  const pushed = await pushedBranch(folder);
  if (pushed && await gitAgrees(folder, ["merge-base", "--is-ancestor", head, pushed])) return { commit: pushed, from: "host", hostReached: host.reached, uncommitted };
  return { commit: head, from: "folder", hostReached: host.reached, uncommitted };
}

async function pushedBranch(folder: string): Promise<string | undefined> {
  const local = await git(folder, ["branch", "--show-current"]);
  if (!local) return undefined;
  const setting = (name: string) => git(folder, ["config", `branch.${local}.${name}`]).catch(() => "");
  const [remote, tracked] = [await setting("remote") || "origin", (await setting("merge")).replace(/^refs\/heads\//, "") || local];
  await fetchBranch(folder, remote, tracked);
  return commitAt(folder, `refs/remotes/${remote}/${tracked}`);
}
