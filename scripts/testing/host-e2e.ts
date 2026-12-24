import { globSync } from "node:fs";
import path from "node:path";

// Most e2e files drive dusk bot's own logic through a real server and fake engines, which is the same on every OS, so CI
// runs them on Linux only. The files below also run on the Windows and macOS shards, which set DUSK_VITEST_E2E=host:
// each one either has a test that never runs on Linux or depends on how the OS treats paths, processes or Chrome.
export const E2E = /\.e2e\.test\.[cm]?[jt]s$/;

export const HOST_E2E: Readonly<Record<string, string>> = {
  "apps/server/acp-shutdown.e2e.test.ts": "Windows ends an engine on SIGTERM at once, without its exit handlers",
  "apps/server/browser/egress/hostile-pages.e2e.test.ts": "a real Chrome behind the egress gate on each OS",
  "apps/server/headless-cli.e2e.test.ts": "the dusk command line as a real process on each OS",
  "apps/server/setup-import.e2e.test.ts": "importing through links, which Windows makes as junctions",
  "apps/server/voice-notes.e2e.test.ts": "the built-in Mac voices",
  "apps/server/winuse.e2e.test.ts": "whether winuse is installed on this PC, which only Windows can answer",
  "scripts/testing/local-browser.e2e.test.ts": "native Mac browsing without a VPS or container commands, with opt-in headless binaries",
};

/** True on the CI shards that run only HOST_E2E of the e2e files. */
export function hostE2eOnly(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.DUSK_VITEST_E2E === "host";
}

/** Whether a repo-relative POSIX path is an e2e file that runs on Linux only. */
export function isPortableE2e(file: string): boolean {
  return E2E.test(file) && !Object.hasOwn(HOST_E2E, file);
}

/** The repo-relative POSIX paths of every e2e file the include globs find that runs on Linux only. */
export function portableE2eFiles(root: string, include: readonly string[]): string[] {
  return globSync([...include], { cwd: root, exclude: (file) => /(^|[\\/])node_modules$/.test(file) })
    .map((file) => file.split(path.sep).join("/"))
    .filter(isPortableE2e)
    .sort();
}
