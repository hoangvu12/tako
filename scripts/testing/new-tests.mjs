import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OF_THE_SERVER = ["package.json", "apps", "packages"];
const AT_ONCE = { "tests/integration/": 4, "tests/whole-app/": 2 };

const { values: { before, fault, times }, positionals: files } = parseArgs({
  allowPositionals: true,
  options: { before: { type: "string" }, fault: { type: "string" }, times: { type: "string", default: "5" } },
});
if (files.length === 0 || (before && fault)) {
  console.error("usage: node scripts/testing/new-tests.mjs [--before <commit> | --fault <patch of the app>] [--times <number>] <test files>");
  process.exit(2);
}

const folder = mkdtempSync(join(tmpdir(), "tako-new-tests-"));
const otherServer = join(folder, "server");

function copyOtherServer() {
  mkdirSync(otherServer);
  symlinkSync(join(ROOT, "node_modules"), join(otherServer, "node_modules"));
  if (before) {
    const archive = join(folder, "before.tar");
    execFileSync("git", ["archive", "--output", archive, before, ...OF_THE_SERVER], { cwd: ROOT });
    execFileSync("tar", ["-xf", archive, "-C", otherServer]);
    return;
  }
  for (const path of OF_THE_SERVER) cpSync(join(ROOT, path), join(otherServer, path), { recursive: true });
  execFileSync("patch", ["--strip=1", "--fuzz=0", "--input", resolve(fault)], { cwd: otherServer, stdio: "inherit" });
}

let runs = 0, red = 0;
async function run(file, env = {}) {
  const report = join(folder, `${++runs}.json`);
  const vitest = spawn("vp", ["test", "run", "--project", "from-outside", file, "--reporter=json", `--outputFile=${report}`], { cwd: ROOT, env: { ...process.env, ...env }, stdio: "ignore" });
  await new Promise((ends) => vitest.on("close", ends));
  const [{ message, assertionResults }] = JSON.parse(readFileSync(report, "utf8")).testResults;
  return assertionResults.map(({ title, status, duration, failureMessages }) => ({ title, isGreen: status === "passed", seconds: ((duration ?? 0) / 1000).toFixed(1), why: failureMessages[0] ?? message }));
}

async function shareOut(jobs, atOnce) {
  const results = [], waiting = [...jobs];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (waiting.length > 0) results.push(await waiting.shift()());
  }));
  return results.flat();
}

const kinds = Object.entries(AT_ONCE).map(([start, atOnce]) => ({ files: files.filter((file) => file.startsWith(start)), atOnce }));
async function seesRed() {
  copyOtherServer();
  const server = [process.execPath, "--experimental-strip-types", "--import", join(otherServer, "apps/server/testing/moved-clock-hooks.mjs"), join(otherServer, "apps/server/index.ts")];
  console.log(before ? `On the version before (${before.slice(0, 10)}):` : `With ${fault}:`);
  for (const { files, atOnce } of kinds) {
    for (const { title, isGreen, why } of await shareOut(files.map((file) => () => run(file, { TAKO_TEST_SERVER_COMMAND: JSON.stringify(server) })), atOnce)) {
      const [, step, reason] = /went red in the step "(.+?)"\..*\n\n(.*)/.exec(why ?? "") ?? [];
      if (step) console.log(`  seen red: ${title}\n    in the step "${step}"\n    because: ${reason}`);
      else if (isGreen) console.log(`  green: ${title}\n    Break on purpose what it guards, and show it red with --fault <patch>.`);
      else {
        console.log(`  RED FOR ANOTHER REASON: ${title}\n    ${why}`);
        red += 1;
      }
    }
  }
}

if (before || fault) await seesRed();
console.log(`On this version, ${times} times:`);
for (const { files, atOnce } of kinds) {
  const jobs = files.flatMap((file) => Array.from({ length: Number(times) }, () => () => run(file)));
  for (const { title, isGreen, seconds, why } of await shareOut(jobs, atOnce)) {
    console.log(`  ${isGreen ? "green" : "RED"} in ${seconds} s: ${title}`);
    if (isGreen) continue;
    red += 1;
    console.log(why);
  }
}
rmSync(folder, { recursive: true, force: true });
process.exit(red > 0 ? 1 : 0);
