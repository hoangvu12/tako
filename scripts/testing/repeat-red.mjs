import { spawnSync } from "node:child_process";
import { globSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CACHE = resolve(ROOT, ".tako-scratch/vite");

const testsShareOneSetup = (file) => /\bbeforeAll\(/.test(readFileSync(resolve(ROOT, file), "utf8"));

const caches = globSync("**/results.json", { cwd: CACHE }).map((path) => resolve(CACHE, path));
if (!caches.length) throw new Error(`the test runner left no results.json in ${CACHE}`);
for (const path of caches) {
  const results = JSON.parse(readFileSync(path, "utf8"));
  for (const { files } of Object.values(results.projects)) {
    for (const [file, result] of Object.entries(files)) {
      if (result.failedTests && testsShareOneSetup(file)) delete result.failedTests;
    }
  }
  writeFileSync(path, JSON.stringify(results));
}
process.exitCode = spawnSync("vp", ["test", "run", "--last-failed", "--reporter=default"], { stdio: "inherit" }).status ?? 1;
