// The owner's own app and config must come out of a smoke run exactly as they went in. `snapshot()` before the app
// starts, `compare()` after it is gone: config files must be byte-identical.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const home = homedir();
const APP = join(home, "Library", "Application Support", "tako");
// what only the owner changes: any byte different is a failure
const STRICT = [
  ...listFiles(join(home, ".config", "tako")),
  ...["environments.json", "places-chosen.json", "companion-settings.json", "desktop-prefs.json"].map((name) => join(APP, name)),
  join(home, ".tako", "config.json"),
];

function listFiles(dir) {
  try { return readdirSync(dir).map((name) => join(dir, name)).filter((file) => statSync(file).isFile()); } catch { return []; }
}
const hash = (file) => (existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex") : "absent");

export function snapshot() {
  return Object.fromEntries(STRICT.map((file) => [file, hash(file)]));
}

/** Returns the problems found (empty when the owner's setup is untouched). */
export function compare(before) {
  const problems = [];
  for (const [file, was] of Object.entries(before)) {
    if (hash(file) !== was) problems.push(`${file.replace(home, "~")} changed during the run`);
  }
  return problems;
}
