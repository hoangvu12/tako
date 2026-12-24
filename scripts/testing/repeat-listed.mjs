import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadRetryList } from "./ci-retry-list.mjs";

const TIMES = 20;
const LAST_START_MS = 25 * 60_000;

const list = loadRetryList();
const file = process.argv[2];

if (!file) {
  console.log(JSON.stringify([...new Set(list.map((entry) => entry.file))]));
  process.exit(0);
}

const listed = new Map(list.filter((entry) => entry.file === file).map((entry) => [entry.test, { ran: 0, red: 0, everRan: false, error: "" }]));
if (listed.size === 0) throw new Error(`no listed test in ${file}`);
const pattern = `^(${[...listed.keys()].map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`;
const report = join(mkdtempSync(join(tmpdir(), "repeat-listed-")), "report.json");
const started = Date.now();
for (let time = 1; time <= TIMES && Date.now() - started < LAST_START_MS; time++) {
  spawnSync("vp", ["test", "run", file, "-t", pattern, "--reporter=default", "--reporter=json", `--outputFile.json=${report}`], { stdio: "inherit", env: { ...process.env, CI: "" } });
  const { testResults } = JSON.parse(readFileSync(report, "utf8"));
  for (const { message, assertionResults } of testResults) {
    for (const { ancestorTitles, title, status, failureMessages } of assertionResults) {
      const counted = listed.get([...ancestorTitles, title].join(" > "));
      if (!counted) continue;
      counted.ran += 1;
      counted.everRan ||= status === "passed" || status === "failed";
      if (status === "passed") continue;
      counted.red += 1;
      counted.error ||= (failureMessages[0] || message || "its setup failed").split("\n")[0];
    }
  }
}

const cell = (text) => text.replaceAll("|", "\\|");
const summary = [
  `### ${file}`,
  "",
  "| Test | Red | First error |",
  "|---|---|---|",
  ...[...listed].map(([name, { ran, red, error }]) => `| ${cell(name)} | ${red} of ${ran} | ${cell(error)} |`),
  "",
].join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if ([...listed.values()].some(({ everRan }) => !everRan)) throw new Error("a listed test never ran");
