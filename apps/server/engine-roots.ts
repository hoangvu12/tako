import { join } from "node:path";

/** The npm prefix engines are installed and updated into. */
export function npmEnginesPrefix(dataDir: string): string {
  return join(dataDir, "tools", "npm");
}

/** Antigravity's own runtime releases, one folder per platform. */
export function antigravityRuntimesRoot(dataDir: string): string {
  return join(dataDir, "tools", "antigravity-acp");
}

/** AIs' own standalone builds the app installs without Node.js: per engine, its versions and the bin/ on PATH. */
export function standaloneEnginesRoot(dataDir: string): string {
  return join(dataDir, "tools", "standalone");
}

/** Codex builds the app keeps side by side, one npm folder per version, and the bin/ that points at the one in use. */
export function codexVersionsRoot(dataDir: string): string {
  return join(dataDir, "tools", "codex");
}
