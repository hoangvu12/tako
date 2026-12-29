import { spawn } from "node:child_process";

import { augmentedPath } from "../env-path.ts";

const NEVER_ASKS = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_ASKPASS: "", SSH_ASKPASS_REQUIRE: "never", GIT_LFS_SKIP_SMUDGE: "1" };
const NO_HOOKS = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];
const TIMEOUT_MS = 10 * 60_000;

export class GitError extends Error {
  readonly exitCode: number | null;
  constructor(step: string, exitCode: number | null, detail: string) {
    super(`git ${step} failed: ${detail.trim().slice(-400) || `exit code ${exitCode}`}`);
    this.exitCode = exitCode;
  }
}

export async function runGit(cwd: string, args: readonly string[], options: { env?: Record<string, string>; stdin?: string } = {}): Promise<string> {
  const child = spawn("git", ["-C", cwd, ...NO_HOOKS, ...args], {
    windowsHide: true, timeout: TIMEOUT_MS, env: { ...process.env, PATH: augmentedPath(), ...NEVER_ASKS, ...options.env },
  });
  const out: Buffer[] = [], errors: Buffer[] = [];
  child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
  child.stderr.on("data", (chunk: Buffer) => errors.push(chunk));
  child.stdin.on("error", () => {});
  child.stdin.end(options.stdin ?? "");
  const exitCode = await new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  if (exitCode !== 0) throw new GitError(args[0]!, exitCode, Buffer.concat(errors).toString("utf8"));
  return Buffer.concat(out).toString("utf8");
}

export const gitLine = async (...asked: Parameters<typeof runGit>): Promise<string> => (await runGit(...asked)).replace(/\r?\n$/u, "");
export const gitRecords = async (...asked: Parameters<typeof runGit>): Promise<string[]> => (await runGit(...asked)).split("\0").filter(Boolean);
