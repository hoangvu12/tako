import { tmpdir } from "node:os";
import { pullRequestKey, type PullRequest, type PullRequestAddress } from "../../packages/shared/pull-request.ts";
import { augmentedPath } from "./env-path.ts";
import { execCli } from "./procs.ts";

const TIMEOUT_MS = 10_000;
const MAX_OUTPUT = 1024 * 1024;
const FRESH_MS = 110_000;
const KEPT = 500;
const AT_ONCE = 4;
const DESCRIPTION_CHARS = 400;
const FIELDS = "title,body,state,isDraft,author,additions,deletions,headRefName,baseRefName";

function gh(args: string[]): Promise<string | null> {
  return new Promise((resolve) => execCli("gh", args, {
    cwd: tmpdir(), timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT,
    env: { ...process.env, PATH: augmentedPath(), GH_HOST: "github.com", GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" },
  }, (error, stdout) => resolve(error ? null : stdout)));
}

export function plainDescription(body: string): string {
  const text = body
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/^\s*#{1,6}\s.*$/gm, " ")
    .replace(/^\s*(?:>|[-*+](?:\s+\[[ xX]\])?|\d+\.)\s+/gm, "")
    .replace(/(\*\*|__|~~|`)(.+?)\1/g, "$2")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > DESCRIPTION_CHARS ? `${text.slice(0, DESCRIPTION_CHARS).trimEnd()}…` : text;
}

function readPullRequest(output: string, signedInAs: string | null): PullRequest | null {
  try {
    const found = JSON.parse(output) as Record<string, any>;
    const login = String(found.author?.login ?? "").replace(/^app\//, "");
    const state = found.state === "MERGED" ? "merged" : found.state === "CLOSED" ? "closed" : found.isDraft ? "draft" : "open";
    return {
      state,
      title: String(found.title),
      description: plainDescription(String(found.body ?? "")),
      author: { login, ...(login && login === signedInAs ? { you: true as const } : {}) },
      head: String(found.headRefName),
      base: String(found.baseRefName),
      additions: Number(found.additions),
      deletions: Number(found.deletions),
    };
  } catch {
    return null;
  }
}

export function createPullRequests() {
  const known = new Map<string, { at: number; pull: PullRequest | null }>();
  const running = new Map<string, Promise<PullRequest | null>>();
  const waiting: Array<() => void> = [];
  let active = 0;
  let signedInAs: Promise<string | null> | undefined;

  async function inTurn<T>(work: () => Promise<T>): Promise<T> {
    if (active >= AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
    else active += 1;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  }

  async function login(): Promise<string | null> {
    signedInAs ??= gh(["api", "user", "--jq", ".login"]).then((output) => output?.trim() || null);
    const name = await signedInAs;
    if (!name) signedInAs = undefined;
    return name;
  }

  async function ask({ owner, repo, number }: PullRequestAddress): Promise<PullRequest | null> {
    const [output, name] = await Promise.all([gh(["pr", "view", String(number), "--repo", `${owner}/${repo}`, "--json", FIELDS]), login()]);
    return output === null ? null : readPullRequest(output, name);
  }

  return function lookUp(address: PullRequestAddress): Promise<PullRequest | null> {
    const key = pullRequestKey(address), last = known.get(key);
    if (last && Date.now() - last.at < FRESH_MS) return Promise.resolve(last.pull);
    let asked = running.get(key);
    if (!asked) {
      asked = inTurn(() => ask(address)).then((pull) => {
        const kept = pull ?? last?.pull ?? null;
        known.delete(key);
        known.set(key, { at: Date.now(), pull: kept });
        if (known.size > KEPT) known.delete(known.keys().next().value!);
        return kept;
      }).finally(() => running.delete(key));
      running.set(key, asked);
    }
    return asked;
  };
}
