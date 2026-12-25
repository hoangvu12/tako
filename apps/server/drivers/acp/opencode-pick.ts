import { statSync } from "node:fs";

import { appStandaloneProgram, isAppStandaloneCopy } from "../../engine-standalone.ts";
import { findCliCandidates } from "../../env-path.ts";
import { execCli } from "../../procs.ts";
import { OPENCODE_STANDALONE } from "./opencode-release.ts";
import { parseVersionTriple, versionAtLeast, versionFromProbe } from "./version-probe.ts";

export interface OpenCodePickDeps {
  own(): string | null;
  found(cli: string, path: string | undefined): string | undefined;
  version(program: string): Promise<string | null>;
}

const versions = new Map<string, Promise<string | null>>();

/** The `--version` a program answers, or null. An npm `opencode.cmd` shim runs what it wraps: Windows Node refuses to
 * spawn a .cmd without a shell (EINVAL, CVE-2024-27980). */
export function probeOpenCodeVersion(program: string): Promise<string | null> {
  let stamp = "-";
  try { const stat = statSync(program); stamp = `${stat.size}:${stat.mtimeMs}`; } catch {}
  const key = `${program}\u0000${stamp}`;
  let read = versions.get(key);
  if (!read) {
    read = new Promise((resolve) => execCli(program, ["--version"], { timeout: 8_000 }, (error, stdout, stderr) => resolve(error ? null : versionFromProbe(stdout, stderr))));
    versions.set(key, read);
    void read.then((version) => { if (version === null) versions.delete(key); });
  }
  return read;
}

const DEFAULT_DEPS: OpenCodePickDeps = {
  own: () => appStandaloneProgram(OPENCODE_STANDALONE),
  found: (cli, path) => (isAppStandaloneCopy(cli, undefined, path) ? undefined : findCliCandidates(cli, path)[0]),
  version: probeOpenCodeVersion,
};

export async function openCodeCommand(cli: string, path: string | undefined, deps: OpenCodePickDeps = DEFAULT_DEPS): Promise<{ command: string; env?: Record<string, string> }> {
  if (cli !== "opencode") return { command: cli };
  const found = deps.found(cli, path);
  if (!found) return { command: cli };
  const version = parseVersionTriple((await deps.version(found)) ?? "");
  const pinned = parseVersionTriple(OPENCODE_STANDALONE.version)!;
  if (version && versionAtLeast(version, pinned)) return { command: cli };
  const own = deps.own();
  // a pinned build Windows will not start (Smart App Control, an antivirus hold, a blocked download) fails every turn at
  // spawn, while the person's own copy still answers
  if (!own || !parseVersionTriple((await deps.version(own)) ?? "")) return { command: cli };
  return { command: own, env: { ...OPENCODE_STANDALONE.runEnv } };
}
