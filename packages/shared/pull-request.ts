export const GITHUB_OWNER = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})";
export const GITHUB_REPO = "[A-Za-z0-9._-]{1,100}";

export interface PullRequestAddress {
  owner: string;
  repo: string;
  number: number;
}

/** A pull request as its card shows it. `description` is plain text. */
export interface PullRequest {
  state: "open" | "draft" | "merged" | "closed";
  title: string;
  description: string;
  author: { login: string; you?: true };
  head: string;
  base: string;
  additions: number;
  deletions: number;
}

export const pullRequestKey = ({ owner, repo, number }: PullRequestAddress): string => `${owner}/${repo}#${number}`.toLowerCase();

const ADDRESS = new RegExp(`^${GITHUB_OWNER}/${GITHUB_REPO}#[1-9][0-9]{0,6}$`);

export function pullRequestAddress(owner: string | null, repo: string | null, number: string | null): PullRequestAddress | null {
  if (!owner || !repo || !number || repo === "." || repo === ".." || !ADDRESS.test(`${owner}/${repo}#${number}`)) return null;
  return { owner, repo, number: Number(number) };
}

const LINK = new RegExp(`https?://(?:www\\.)?github\\.com/(${GITHUB_OWNER})/(${GITHUB_REPO})/pull/([0-9]{1,7})(?![0-9])`, "gi");

export function linksPullRequest(text: string, address: PullRequestAddress): boolean {
  const wanted = pullRequestKey(address);
  return [...text.matchAll(LINK)].some(([, owner, repo, number]) => pullRequestKey({ owner: owner!, repo: repo!, number: Number(number) }) === wanted);
}
