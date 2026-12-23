import type { ExecFileException } from "node:child_process";
import { tmpdir } from "node:os";
import { pullRequestKey, type PullRequest, type PullRequestAddress } from "../../packages/shared/pull-request.ts";
import { augmentedPath } from "./env-path.ts";
import { execCli } from "./procs.ts";

const TIMEOUT_MS = 10_000;
const MAX_OUTPUT = 1024 * 1024;
const FRESH_MS = 110_000;
const SHOWN_WHILE_UNREACHED_MS = 10 * 60_000;
const KEPT = 500;
const AT_ONCE = 4;
const DESCRIPTION_CHARS = 400;
const FIELDS = "title,body,state,isDraft,author,additions,deletions,headRefName,baseRefName";

type Answer = { output: string } | "refused" | "unreached";
export type Look = { pull: PullRequest | null } | "unreached";

/** How gh (2.x) words an answer that never came: its own line for a failed name lookup, Go's for any other failed request, GitHub's 5xx and its rate limit. */
const UNREACHED = /^error connecting to |^(?:Get|Post) "https?:|\bHTTP 5\d\d\b|\brate limit\b/m;

function gh(args: string[], deadline: number): Promise<Answer> {
  const timeout = deadline - Date.now();
  if (timeout <= 0) return Promise.resolve("unreached");
  return new Promise((resolve) => execCli("gh", args, {
    cwd: tmpdir(), timeout, maxBuffer: MAX_OUTPUT,
    env: { ...process.env, PATH: augmentedPath(), GH_HOST: "github.com", GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" },
  }, (error, output, words) => {
    if (!error) return resolve({ output });
    resolve((error as ExecFileException).killed || UNREACHED.test(words ?? "") ? "unreached" : "refused");
  }));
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
  const running = new Map<string, Promise<Look>>();
  const waiting = new Set<() => void>();
  let active = 0;
  let signedInAs: Promise<string | null> | undefined;

  function turn(deadline: number): Promise<boolean> {
    if (active < AT_ONCE) {
      active += 1;
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const start = () => {
        clearTimeout(expiry);
        waiting.delete(start);
        resolve(true);
      };
      const expiry = setTimeout(() => {
        waiting.delete(start);
        resolve(false);
      }, deadline - Date.now());
      waiting.add(start);
    });
  }

  function endTurn(): void {
    const [next] = waiting;
    if (next) next();
    else active -= 1;
  }

  async function login(deadline: number): Promise<string | null> {
    signedInAs ??= gh(["api", "user", "--jq", ".login"], deadline).then((answer) => typeof answer === "string" ? null : answer.output.trim() || null);
    const name = await signedInAs;
    if (!name) signedInAs = undefined;
    return name;
  }

  async function ask({ owner, repo, number }: PullRequestAddress, deadline: number): Promise<Look> {
    if (!await turn(deadline)) return "unreached";
    try {
      const [answer, name] = await Promise.all([gh(["pr", "view", String(number), "--repo", `${owner}/${repo}`, "--json", FIELDS], deadline), login(deadline)]);
      if (answer === "unreached") return answer;
      if (answer === "refused") {
        signedInAs = undefined;
        return { pull: null };
      }
      return { pull: readPullRequest(answer.output, name) };
    } finally {
      endTurn();
    }
  }

  return function lookUp(address: PullRequestAddress): Promise<Look> {
    const key = pullRequestKey(address), last = known.get(key);
    if (last && Date.now() - last.at < FRESH_MS) return Promise.resolve({ pull: last.pull });
    let asked = running.get(key);
    if (!asked) {
      asked = ask(address, Date.now() + TIMEOUT_MS).then((look) => {
        if (look === "unreached") return last?.pull && Date.now() - last.at < SHOWN_WHILE_UNREACHED_MS ? { pull: last.pull } : look;
        known.delete(key);
        known.set(key, { at: Date.now(), pull: look.pull });
        if (known.size > KEPT) known.delete(known.keys().next().value!);
        return look;
      }).finally(() => running.delete(key));
      running.set(key, asked);
    }
    return asked;
  };
}
