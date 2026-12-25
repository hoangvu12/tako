import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { resolveProxy } from "../proxy-paths.ts";
import { BOT_WORK_ENV } from "../procs.ts";
import { JobRefusal, type JobProcess, type JobRecord } from "./supervisor.ts";

export const JOB_NOTIFY_PATH = "/api/internal/jobs/notify";
export const NOTIFY_SCRIPT = resolveProxy("jobs/tako-notify");
export const TELEGRAM_WATCH_SCRIPT = resolveProxy("jobs/telegram-watch");

/** What a job's environment starts from, taken from the server's own: never a key, a token or a Tako setting. */
const BASE_NAMES = ["PATH", "LANG", "LANGUAGE", "TZ", "TERM", "USER", "LOGNAME", "SHELL", "TMPDIR", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS", "TAKO_TELEGRAM_API_URL"];
/** Names a job may not set itself: its placement, its network path and Tako's own. */
const RESERVED = new Set(["PATH", "HOME", "PWD", "SHELL", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "NODE_OPTIONS", "LD_PRELOAD", "LD_LIBRARY_PATH"]);
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** Why a job may not set this environment name, or null. */
export function envNameRefusal(name: string): string | null {
  if (!ENV_NAME.test(name)) return `${name} is not a plain environment name (letters, digits and _).`;
  const upper = name.toUpperCase();
  if (RESERVED.has(upper) || upper.startsWith("TAKO_") || upper.startsWith("DYLD_")) {
    return `${name} is set by Tako; pick another name.`;
  }
  return null;
}

export interface LaunchDeps {
  dataDir: string;
  port: number;
  /** The value of a secret the person keeps in their Vault for this bot, or null. */
  secret(label: string, botId: string): Promise<string | null>;
  env?: NodeJS.ProcessEnv;
  execPath?: string;
}

/** The job's PATH: tako-notify first, then the server's own, always with the system's folders. */
export function jobPath(bin: string, serverPath: string | undefined): string {
  const parts = [bin, ...(serverPath ?? "").split(":").filter(Boolean)];
  for (const system of ["/usr/local/bin", "/usr/bin", "/bin"]) if (!parts.includes(system)) parts.push(system);
  return parts.join(":");
}

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

export function jobsFolder(dataDir: string, botId: string): string {
  return join(dataDir, "workspaces", botId, ".jobs");
}

const plainSlug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "job";

export function labelSlug(label: string): string {
  const name = label.trim().toLowerCase(), slug = plainSlug(name);
  if (slug === name.replaceAll(" ", "-") && !name.includes("-")) return slug;
  return `${slug}-${createHash("sha256").update(name).digest("hex").slice(0, 12)}`;
}

const stateFolder = (dataDir: string, botId: string, slug: string) => join(jobsFolder(dataDir, botId), "state", slug);

/** Gives each saved job a copy of the state it kept under its label's plain slug, which several labels could share. */
export function bringStateAlong(dataDir: string, jobs: readonly Pick<JobRecord, "botId" | "label">[]): void {
  for (const { botId, label } of jobs) {
    const from = stateFolder(dataDir, botId, plainSlug(label)), to = stateFolder(dataDir, botId, labelSlug(label)), copying = `${to}.copying`;
    if (existsSync(to) || !existsSync(from)) continue;
    rmSync(copying, { recursive: true, force: true });
    cpSync(from, copying, { recursive: true });
    renameSync(copying, to);
  }
}

/** The command line that runs a script of Tako's own with the node it runs on (Electron's binary, as node). */
export function nodeScriptCommand(script: string, execPath = process.execPath): string {
  return `${shellQuote(execPath)} ${shellQuote(script)}`;
}

export function createJobLauncher(deps: LaunchDeps) {
  const env = deps.env ?? process.env;
  const execPath = deps.execPath ?? process.execPath;
  return async (job: JobRecord, token: string): Promise<{ process: JobProcess; secrets: string[] }> => {
    if (process.platform === "win32") throw new JobRefusal("Background jobs need a Mac or Linux computer; this one runs Windows.");
    if (!existsSync(job.cwd)) throw new JobRefusal(`The job's folder ${job.cwd} is gone.`);
    const folder = jobsFolder(deps.dataDir, job.botId), bin = join(folder, "bin"), home = join(folder, "home"), state = stateFolder(deps.dataDir, job.botId, labelSlug(job.label));
    for (const dir of [bin, home, state]) mkdirSync(dir, { recursive: true, mode: 0o700 });
    const notify = join(bin, "tako-notify");
    writeFileSync(notify, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${shellQuote(execPath)} ${shellQuote(NOTIFY_SCRIPT)} "$@"\n`, { mode: 0o755 });
    chmodSync(notify, 0o755);

    const secrets: Record<string, string> = {};
    for (const [name, label] of Object.entries(job.secrets)) {
      const value = await deps.secret(label, job.botId);
      if (value === null) throw new JobRefusal(`${label} is not in the person's Vault for this bot any more. Ask for it again with request_credential, then start the job again.`);
      secrets[name] = value;
    }
    const base: Record<string, string> = {};
    for (const name of BASE_NAMES) if (env[name]) base[name] = env[name]!;
    const childEnv: Record<string, string> = {
      ...base, ...job.env, ...secrets, ...BOT_WORK_ENV,
      PATH: jobPath(bin, env.PATH),
      PYTHONUNBUFFERED: "1",
      ELECTRON_RUN_AS_NODE: "1",
      TAKO_JOB_ID: job.id,
      TAKO_JOB_DIR: state,
      TAKO_JOB_TOKEN: token,
      TAKO_JOB_NOTIFY_URL: `http://127.0.0.1:${deps.port}${JOB_NOTIFY_PATH}`,
    };
    const child = spawn(existsSync("/usr/bin/nice") ? "/usr/bin/nice" : "nice", ["-n", "10", "sh", "-c", job.command],
      { cwd: job.cwd, env: { ...childEnv, HOME: env.HOME ?? home }, stdio: ["ignore", "pipe", "pipe"], detached: true });
    return { process: child, secrets: Object.values(secrets) };
  };
}
