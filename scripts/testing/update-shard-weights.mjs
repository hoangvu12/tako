import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const JOBS_MEASURED_FOR = {
  "scripts/testing/vitest-shard-weights.json": /^checks \/ tests \(\d+\/\d+\)$/,
  "scripts/testing/browser-suite-weights.json": /^browser \(\d+\/\d+\)$/,
};
const HEAVY_SECONDS = 5;
const E2E = /\.e2e\.test\.[cm]?[jt]s$/;
// The default reporter's line per file: "✓ server/a.test.ts (12 tests) 345ms".
// A fully skipped file prints no time. `gh` prints escapes as a literal "^[".
const FILE_LINE = /\s[✓×❯↓] ((?:[\w.@-]+\/)+[\w.@-]+\.test\.[cm]?[jt]s)(?: \([^)]*\))?(?: (\d+)ms)?\s*$/;
// oxlint-disable-next-line no-control-regex -- strips colour codes from a CI log
const COLOUR = /(?:\u001b|\^\[)\[[\d;]*m/g;

export function secondsPerWeightsFile(runLog) {
  const seconds = Object.fromEntries(Object.keys(JOBS_MEASURED_FOR).map((weightsFile) => [weightsFile, new Map()]));
  for (const line of runLog.split("\n")) {
    const job = line.slice(0, line.indexOf("\t"));
    const weightsFile = Object.keys(JOBS_MEASURED_FOR).find((name) => JOBS_MEASURED_FOR[name].test(job));
    const match = weightsFile && FILE_LINE.exec(line.replace(COLOUR, ""));
    if (match) seconds[weightsFile].set(match[1], Number(match[2] ?? 0) / 1000);
  }
  return seconds;
}

export function buildWeights(samples, exists) {
  const seen = new Map();
  for (const sample of samples) {
    for (const [file, seconds] of sample) seen.set(file, [...(seen.get(file) ?? []), seconds]);
  }
  const weights = {};
  for (const file of [...seen.keys()].sort()) {
    const values = seen.get(file).sort((a, b) => a - b);
    const middle = Math.floor(values.length / 2);
    const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
    if ((median >= HEAVY_SECONDS || E2E.test(file)) && exists(file)) weights[file] = Math.max(1, Math.round(median));
  }
  return weights;
}

function measuredIn(id) {
  const gh = (...args) => execFileSync("gh", ["run", "view", id, ...args], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (JSON.parse(gh("--json", "conclusion")).conclusion !== "success") throw new Error(`run ${id} is not green`);
  const seconds = secondsPerWeightsFile(gh("--log"));
  for (const [weightsFile, files] of Object.entries(seconds)) {
    if (files.size === 0) throw new Error(`run ${id} measured nothing for ${weightsFile}: no job matches ${JOBS_MEASURED_FOR[weightsFile]}`);
  }
  return seconds;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { run: ids = [] } = parseArgs({ options: { run: { type: "string", multiple: true } } }).values;
  if (ids.length === 0) {
    console.error("usage: update-shard-weights.mjs --run <id of a green main.yml run that ran the browser suites> ...\n" +
      "New times in vitest-shard-weights.json also change which tests ready.yml picks for a branch (docs/ci.md, Balance).\n" +
      "Until that is settled they stay old: parts 3 and 6 of 8 take about 2,450 s of file time against 1,800 recorded.");
    process.exit(2);
  }
  const runs = ids.map(measuredIn);
  for (const weightsFile of Object.keys(JOBS_MEASURED_FOR)) {
    const weights = buildWeights(runs.map((seconds) => seconds[weightsFile]), (file) => existsSync(resolve(ROOT, file)));
    writeFileSync(resolve(ROOT, weightsFile), `${JSON.stringify(weights, null, 2)}\n`);
    console.log(`${weightsFile}: ${Object.keys(weights).length} files from ${runs.length} runs`);
  }
}
