import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const TOO_BROAD_TO_TELL = 80;
const TESTS_PER_FILE = 5;
const TESTS_AT_MOST = 24;
const E2E = /^(?:apps\/server|tests)\/.*\.(?:e2e|integration)\.test\.ts$/;
const SERVER_CODE = /^(apps\/server|packages\/shared)\/(?!.*(?:\.test\.|\/testing\/)).*\.ts$/;

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
const [base, head] = process.argv.slice(2);
const changed = git("diff", "--name-only", "--no-renames", "--diff-filter=d", `${base}...${head}`).split("\n").filter((path) => SERVER_CODE.test(path));
const commits = git("log", "--no-merges", "--no-renames", "--name-only", "--format=%x00", base).split("\0")
  .map((names) => names.split("\n").filter(Boolean)).filter((names) => names.length <= TOO_BROAD_TO_TELL);

const mostFirst = (times) => [...times].sort(([a, m], [b, n]) => n - m || a.localeCompare(b));
const picked = new Map();
for (const file of changed) {
  const together = new Map();
  for (const names of commits.filter((one) => one.includes(file))) {
    for (const test of names.filter((path) => E2E.test(path) && existsSync(path))) together.set(test, (together.get(test) ?? 0) + 1);
  }
  for (const [test, times] of mostFirst(together).filter(([, times]) => times > 1).slice(0, TESTS_PER_FILE)) picked.set(test, Math.max(picked.get(test) ?? 0, times));
}
for (const [test] of mostFirst(picked).slice(0, TESTS_AT_MOST)) console.log(test);
