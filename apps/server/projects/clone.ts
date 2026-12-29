import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";

import { augmentedPath } from "../env-path.ts";
import { folderFacts, moveFolder } from "./folder.ts";
import { cloneUrlOf, repoAddress, repoName } from "./repo-address.ts";

const run = promisify(execFile);
const CLONE_MS = 30 * 60_000;
const HOST_OUT_OF_REACH = /could not resolve|couldn't connect|could not connect|failed to connect|connection (?:refused|timed out|reset|closed)|network is unreachable|no route to host|could not read (?:username|password|from remote)|terminal prompts disabled|authentication failed|permission denied|host key verification failed|not found|returned error: 40[134]/iu;

export type Refused = { error: string; reason: "unreachable" | "other" };

async function sshThatNeverAsks(): Promise<{ GIT_SSH_COMMAND?: string }> {
  if (process.env.GIT_SSH_COMMAND || process.env.GIT_SSH) return {};
  const hasOwnCommand = await run("git", ["config", "--get", "core.sshCommand"], { windowsHide: true, env: { ...process.env, PATH: augmentedPath() } }).then(() => true, () => false);
  return hasOwnCommand ? {} : { GIT_SSH_COMMAND: "ssh -o BatchMode=yes" };
}

export async function cloneInto(url: string, unfinishedIn: string, asked = "~"): Promise<{ path: string } | Refused> {
  const into = asked === "~" || asked.startsWith("~/") ? homedir() + asked.slice(1) : asked;
  if (!isAbsolute(into)) return { error: `Name the full path of the folder to clone into, not "${asked}".`, reason: "other" };
  const path = join(into, repoName(url)), unfinished = join(unfinishedIn, randomBytes(8).toString("hex"));
  if (existsSync(path) && readdirSync(path).length) {
    const facts = await folderFacts(path);
    return facts.address === repoAddress(url) ? { path: facts.root }
      : { error: `${path} already holds something else. Name another folder to clone into.`, reason: "other" };
  }
  try {
    mkdirSync(into, { recursive: true });
    mkdirSync(unfinishedIn, { recursive: true });
    await run("git", ["-c", "credential.https://github.com.helper=!gh auth git-credential", "clone", "--", cloneUrlOf(url), unfinished], {
      windowsHide: true, timeout: CLONE_MS, maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, PATH: augmentedPath(), LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", ...await sshThatNeverAsks(), GCM_INTERACTIVE: "never" },
    });
    if (existsSync(path)) rmdirSync(path);
    moveFolder(unfinished, path);
    return { path };
  } catch (error) {
    rmSync(unfinished, { recursive: true, force: true });
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { error: "Git is not installed on this computer, so it can't clone.", reason: "other" };
    const said = String((error as { stderr?: string }).stderr || (error as Error).message).trim().slice(-600);
    return { error: `Couldn't clone ${repoAddress(url)}: ${said}`, reason: HOST_OUT_OF_REACH.test(said) ? "unreachable" : "other" };
  }
}
