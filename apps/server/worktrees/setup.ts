import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { augmentedPath } from "../env-path.ts";
import { commandEnvironment, runProcess, shellInvocation } from "../host-shell-mcp.ts";
import { git } from "./git.ts";

const LIMIT_MS = 20 * 60_000;
const SHOWN = 4_000;

export type SetupResult = { ok: true } | { ok: false; why: string; output: string };

export async function runSetup(command: string, { root, project, signal }: { root: string; project: string; signal?: AbortSignal }): Promise<SetupResult> {
  const windows = process.platform === "win32";
  const env = { ...commandEnvironment({ ...process.env, PATH: augmentedPath() }), TAKO_PROJECT: windows ? project.replaceAll("\\", "/") : project };
  const shell = windows ? await gitBash(root) : undefined;
  if (windows && !shell) return { ok: false, why: "Git's own bash was not found on this computer", output: "" };
  const { file, args } = shell ? { file: shell, args: ["-c", command] } : shellInvocation(command, process.platform, env);
  const { code, timedOut, output } = await runProcess(file, args, { cwd: root, env, timeoutMs: LIMIT_MS, signal, leavesBackground: true });
  if (code === 0) return { ok: true };
  return { ok: false, why: timedOut ? "it ran past its 20-minute limit" : `exit code ${code ?? "unknown"}`, output: output.trimEnd().slice(-SHOWN) };
}

async function gitBash(folder: string): Promise<string | undefined> {
  const bash = resolve(await git(folder, ["--exec-path"]), "../../../bin/bash.exe");
  return existsSync(bash) ? bash : undefined;
}
