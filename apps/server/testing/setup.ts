// Every test file gets a throwaway home, so DATA_DIR (~/.tako) never touches the real one;
// os.homedir() reads HOME / USERPROFILE at call time, and this runs before apps/server/config.ts is imported.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach } from "vite-plus/test";

import { closeMessageDb } from "../message-db-connection.ts";
import { flushDeferredSaves } from "../save-batch.ts";
import { removeTempDir } from "./cleanup.ts";
import { startIn } from "./permission-mode.ts";

const home = mkdtempSync(join(tmpdir(), "tako-test-home-"));
process.env.HOME = home;
process.env.USERPROFILE = home;
// TAKO_DATA_DIR must never escape the throwaway home the suite deletes.
delete process.env.TAKO_DATA_DIR;
// Do not let a developer's Hermes global config path leak into per-test homes.
delete process.env.HERMES_HOME;
// Named explicitly although homedir() already covers it: the device tests delete this directory wholesale.
process.env.TAKO_COMPANION_DIR = join(home, ".tako-companion");

process.env.TAKO_DISABLE_MODEL_CATALOG_FETCH = "1";
Object.assign(process.env, startIn("full"));
process.env.TAKO_DEV_TRUST_LOCAL_BROWSER ??= "1";

const sendAsItIs = globalThis.fetch;
const savesPermissions = (url: string, init: RequestInit | undefined) =>
  (init?.method === "PATCH" || init?.method === "PUT") && URL.canParse(url) && new URL(url).pathname === "/api/config" && typeof init.body === "string" && init.body.includes('"permissions"');
const fromThePersonsPage = (url: string, init: RequestInit | undefined): RequestInit => {
  const headers = new Headers(init?.headers);
  headers.set("sec-fetch-site", "same-origin");
  headers.set("origin", new URL(url).origin);
  return { ...init, headers };
};
globalThis.fetch = (input, init) => sendAsItIs(input, typeof input === "string" && savesPermissions(input, init) ? fromThePersonsPage(input, init) : init);

// cursor-agent 2026.06.04 probes the macOS login keychain (`cursor-keychain-probe`) on startup when SSH env vars are set,
// popping a "Keychain Not Found" dialog under the throwaway HOME above.
process.env.CURSOR_AGENT_CLI_ASSUME_SSH = "0";

// Product code follows navigator.language; pin it so English assertions do not depend on the host locale.
Object.defineProperty(globalThis.navigator, "language", { value: "en", configurable: true });

// Windows will not remove a directory holding an open SQLite database: close it before the reset.
afterEach(closeMessageDb);

// Windows holds a live process's cwd, and a just-killed CLI lets go a beat after the kill returns.
afterAll(async () => {
  // a store's bookkeeping save waits a second: written before the home goes, it is not a failed write logged as the worker closes
  flushDeferredSaves();
  closeMessageDb();
  await removeTempDir(home);
});
