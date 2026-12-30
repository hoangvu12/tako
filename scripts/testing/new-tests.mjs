import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { serverCommandIn } from "../../tests/base/server-command.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const NOT_COPIED = new Set(["node_modules", ".git"]);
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
const otherVersion = join(folder, "version");

function copyOtherVersion() {
  mkdirSync(otherVersion);
  symlinkSync(join(ROOT, "node_modules"), join(otherVersion, "node_modules"));
  if (before) {
    const archive = join(folder, "before.tar");
    execFileSync("git", ["archive", "--output", archive, before], { cwd: ROOT });
    execFileSync("tar", ["-xf", archive, "-C", otherVersion]);
    return;
  }
  for (const name of readdirSync(ROOT)) if (!NOT_COPIED.has(name)) cpSync(join(ROOT, name), join(otherVersion, name), { recursive: true });
  execFileSync("patch", ["--strip=1", "--fuzz=0", "--input", resolve(fault)], { cwd: otherVersion, stdio: "inherit" });
}

function pageOf(version, name) {
  if (!files.some((file) => file.startsWith("tests/whole-app/"))) return {};
  const page = join(folder, name);
  execFileSync("vp", ["build", "--config", "vite.config.ts", "--outDir", page], { cwd: version, stdio: "ignore" });
  return { TAKO_TEST_PAGE_FOLDER: page };
}

let runs = 0, red = 0;
async function run(file, env) {
  const report = join(folder, `${++runs}.json`);
  const vitest = spawn("vp", ["test", "run", file, "--reporter=json", `--outputFile=${report}`], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let said = "";
  for (const output of [vitest.stdout, vitest.stderr]) output.on("data", (piece) => { said += piece; });
  await new Promise((ends) => vitest.on("close", ends));
  const [result] = JSON.parse(readFileSync(report, "utf8")).testResults;
  if (!result) return [{ title: file, isGreen: false, seconds: 0, why: `the run did not start:\n${said}` }];
  const { message, assertionResults } = result;
  return assertionResults.map(({ title, status, duration, failureMessages, meta }) => ({ title, leftOutBecause: meta.leftOutBecause, isGreen: status === "passed", seconds: ((duration ?? 0) / 1000).toFixed(1), why: failureMessages[0] ?? message }));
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
  copyOtherVersion();
  const page = pageOf(otherVersion, "other-page");
  const server = serverCommandIn(otherVersion);
  console.log(before ? `On the version before (${before.slice(0, 10)}):` : `With ${fault}:`);
  for (const { files, atOnce } of kinds) {
    for (const { title, isGreen, why, leftOutBecause } of await shareOut(files.map((file) => () => run(file, { ...page, TAKO_TEST_SERVER_COMMAND: JSON.stringify(server) })), atOnce)) {
      const [, step, reason] = /went red in the step "(.+?)"\..*\n\n(.*)/.exec(why ?? "") ?? [];
      if (leftOutBecause) console.log(`  left out: ${title}\n    because ${leftOutBecause}`);
      else if (step) console.log(`  seen red: ${title}\n    in the step "${step}"\n    because: ${reason}`);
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
const ownPage = pageOf(ROOT, "own-page");
for (const { files, atOnce } of kinds) {
  const jobs = files.flatMap((file) => Array.from({ length: Number(times) }, () => () => run(file, ownPage)));
  for (const { title, isGreen, seconds, why, leftOutBecause } of await shareOut(jobs, atOnce)) {
    if (leftOutBecause) {
      console.log(`  left out: ${title}\n    because ${leftOutBecause}`);
      continue;
    }
    console.log(`  ${isGreen ? "green" : "RED"} in ${seconds} s: ${title}`);
    if (isGreen) continue;
    red += 1;
    console.log(why);
  }
}
rmSync(folder, { recursive: true, force: true });
process.exit(red > 0 ? 1 : 0);
