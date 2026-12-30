import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { RUN_BY_THEMSELVES } from "./browser-suites.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const TEST_WEIGHTS_FILE = "scripts/testing/vitest-shard-weights.json";
const BROWSER_WEIGHTS_FILE = "scripts/testing/browser-suite-weights.json";
const JOBS_MEASURED_FOR = {
  [TEST_WEIGHTS_FILE]: /^checks \/ tests \(\d+\/\d+\)$/,
  [BROWSER_WEIGHTS_FILE]: /^browser \(.+\)$/,
};
const JOB_SECONDS_FILE = "scripts/testing/browser-job-seconds.json";
const HEAVY_SECONDS = 5;
const E2E = /\.(?:e2e|integration)\.test\.[cm]?[jt]s$/;
// The default reporter's line per file: "✓ server/a.test.ts (12 tests) 345ms".
// A fully skipped file prints no time. `gh` prints escapes as a literal "^[".
const FILE_LINE = /\s[✓×❯↓] (?:\|[\w-]+\| | [\w-]+ {2})?((?:[\w.@-]+\/)+[\w.@-]+\.test\.[cm]?[jt]s)(?: \([^)]*\))?(?: (\d+)ms)?\s*$/;
// oxlint-disable-next-line no-control-regex -- strips colour codes from a CI log
const COLOUR = /(?:\u001b|\^\[)\[[\d;]*m/g;

function* testFilesIn(runLog) {
  for (const line of runLog.split("\n")) {
    const job = line.slice(0, line.indexOf("\t"));
    const weightsFile = Object.keys(JOBS_MEASURED_FOR).find((name) => JOBS_MEASURED_FOR[name].test(job));
    const match = weightsFile && FILE_LINE.exec(line.replace(COLOUR, ""));
    if (match && !(weightsFile === BROWSER_WEIGHTS_FILE && RUN_BY_THEMSELVES.includes(match[1]))) {
      yield { job, weightsFile, file: match[1], seconds: Number(match[2] ?? 0) / 1000 };
    }
  }
}

export function secondsPerWeightsFile(runLog) {
  const measured = Object.fromEntries(Object.keys(JOBS_MEASURED_FOR).map((weightsFile) => [weightsFile, new Map()]));
  for (const { weightsFile, file, seconds } of testFilesIn(runLog)) measured[weightsFile].set(file, seconds);
  return measured;
}

export function secondsHeldByBrowserJobs(jobs, runLog) {
  const browserJobs = jobs.filter(({ name }) => JOBS_MEASURED_FOR[BROWSER_WEIGHTS_FILE].test(name));
  const held = new Map(browserJobs.map(({ name, startedAt, completedAt }) => [name, (Date.parse(completedAt) - Date.parse(startedAt)) / 1000]));
  for (const { job, seconds } of testFilesIn(runLog)) if (held.has(job)) held.set(job, held.get(job) - seconds);
  return new Map([...held].map(([name, seconds]) => [name.slice("browser (".length, -1), seconds]));
}

function mediansOf(samples) {
  const seen = new Map();
  for (const sample of samples) {
    for (const [name, seconds] of sample) seen.set(name, [...(seen.get(name) ?? []), seconds]);
  }
  return [...seen.keys()].sort().map((name) => {
    const values = seen.get(name).sort((a, b) => a - b);
    const middle = Math.floor(values.length / 2);
    return [name, values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2];
  });
}

export function buildWeights(samples, exists) {
  const weights = {};
  for (const [file, median] of mediansOf(samples)) {
    if ((median >= HEAVY_SECONDS || E2E.test(file)) && exists(file)) weights[file] = Math.max(1, Math.round(median));
  }
  return weights;
}

function measuredIn(id, weightsFile) {
  const gh = (...args) => execFileSync("gh", ["run", "view", id, ...args], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const { conclusion, jobs } = JSON.parse(gh("--json", "conclusion,jobs"));
  if (conclusion !== "success") throw new Error(`run ${id} is not green`);
  const log = gh("--log");
  const seconds = secondsPerWeightsFile(log)[weightsFile];
  if (seconds.size === 0) throw new Error(`run ${id} measured nothing for ${weightsFile}: no job matches ${JOBS_MEASURED_FOR[weightsFile]}`);
  return { seconds, jobs, log };
}

function write(file, entries, what, runs) {
  writeFileSync(resolve(ROOT, file), `${JSON.stringify(entries, null, 2)}\n`);
  console.log(`${file}: ${Object.keys(entries).length} ${what} from ${runs.length} runs`);
}

function refresh(ids, weightsFile) {
  const runs = ids.map((id) => measuredIn(id, weightsFile));
  write(weightsFile, buildWeights(runs.map(({ seconds }) => seconds), (file) => existsSync(resolve(ROOT, file))), "files", runs);
  return runs;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { run = [], pass = [] } = parseArgs({ options: { run: { type: "string", multiple: true }, pass: { type: "string", multiple: true } } }).values;
  if (run.length + pass.length === 0) {
    console.error("usage: update-shard-weights.mjs [--run <id of a green main.yml run>]... [--pass <id of a green browser.yml run>]...\n" +
      "New times in vitest-shard-weights.json also change which tests ready.yml picks for a branch (docs/ci.md, Balance).");
    process.exit(2);
  }
  if (run.length > 0) refresh(run, TEST_WEIGHTS_FILE);
  if (pass.length > 0) {
    const passes = refresh(pass, BROWSER_WEIGHTS_FILE);
    const held = mediansOf(passes.map(({ jobs, log }) => secondsHeldByBrowserJobs(jobs, log))).map(([job, seconds]) => [job, Math.round(seconds)]);
    write(JOB_SECONDS_FILE, Object.fromEntries(held), "browser jobs", passes);
  }
}
