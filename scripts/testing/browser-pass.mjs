import { execFileSync, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const APP = [
  "apps", "packages", "scripts", "skills", "deploy", "build", "third_party", "docs", "README.md", "LICENSE",
  "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.json", "vite.config.ts", "vitest.config.ts", "agent-browser.json", ".gitattributes",
  ".github/actions", ".github/workflows/main.yml", ".github/workflows/ready.yml", ".github/workflows/browser.yml", ".github/workflows/browser-clock.yml",
];
const HOURS_BETWEEN_PASSES = 6;
const LONGEST_WAIT_UNTIL_LISTED_MS = 120_000;
const START_A_PASS = "gh workflow run browser.yml --ref main -R hoangvu12/tako";

export const TEST_PARTS = { alone: 14, besideAPass: 9 };

const isGreen = ({ conclusion }) => conclusion === "success";
const isOpen = ({ status }) => status !== "completed";
const isOnMain = ({ branch }) => branch === "main";
const short = (commit) => commit.slice(0, 10);

export function testPartsBeside(passes) {
  return passes.some(isOpen) ? TEST_PARTS.besideAPass : TEST_PARTS.alone;
}

export function whetherPassIsDue({ passes, appChangedSince, now }) {
  const onMain = passes.filter(isOnMain);
  const recent = onMain.find(({ created }) => now - Date.parse(created) < HOURS_BETWEEN_PASSES * 3_600_000);
  if (recent) return { isDue: false, why: `a pass was started less than ${HOURS_BETWEEN_PASSES} hours ago, at ${recent.created}` };
  const green = onMain.find(isGreen);
  if (!green) return { isDue: true, why: "no pass on main was green yet" };
  return appChangedSince(green.commit)
    ? { isDue: true, why: `the app changed since the last green pass, on ${short(green.commit)}` }
    : { isDue: false, why: `the app is the same as in the last green pass, on ${short(green.commit)}` };
}

export function whetherClockStartsPass({ mainRuns, ...asked }) {
  if (mainRuns.some((run) => isOnMain(run) && isOpen(run))) return { isDue: false, why: "a run of main.yml is running or waiting, and asks by itself once its tests are done" };
  return whetherPassIsDue(asked);
}

export function whyNotReleased({ commit, mainRuns, passes, isInHistory, appChangedSince }) {
  const missing = [
    { name: "The full run after a merge (main.yml)", runs: mainRuns, next: "It starts by itself after a merge: wait until it is green, or repair what is red in it." },
    { name: "The browser pass (browser.yml)", runs: passes, next: `Start one: ${START_A_PASS}` },
  ].flatMap(({ name, runs, next }) => {
    const green = runs.find((run) => isOnMain(run) && isGreen(run) && isInHistory(run.commit));
    if (green && !appChangedSince(green.commit)) return [];
    return [`${name}: ${green ? `last green on ${green.commit}, and the app changed after that.` : "never green on main up to this commit."}\n  ${next}`];
  });
  if (missing.length === 0) return null;
  return `Nothing is released. This app has not passed every check yet. Missing for ${commit}:\n\n${missing.join("\n\n")}`;
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const isInHistory = (commit) => spawnSync("git", ["merge-base", "--is-ancestor", commit, "HEAD"]).status === 0;
function appChangedSince(commit) {
  const { status, stderr } = spawnSync("git", ["diff", "--quiet", commit, "HEAD", "--", ...APP], { encoding: "utf8" });
  if (status !== 0 && status !== 1) throw new Error(`git could not compare with ${commit}: ${stderr}`);
  return status === 1;
}

const FIELDS = "[.workflow_runs[] | {id, commit: .head_sha, branch: .head_branch, status, conclusion, created: .created_at}]";
const runsOf = (workflow, only = "") =>
  JSON.parse(execFileSync("gh", ["api", `repos/{owner}/{repo}/actions/workflows/${workflow}/runs?per_page=100${only}`, "--jq", FIELDS], { encoding: "utf8" }));

async function startIf({ isDue, why }, passes) {
  console.log(`${isDue ? "Starting a browser pass" : "No browser pass"}: ${why}.`);
  if (!isDue) return;
  execFileSync("gh", ["workflow", "run", "browser.yml", "--ref", "main", "-f", "at-once=5"], { stdio: "inherit" });
  const known = new Set(passes.map(({ id }) => id));
  for (const until = Date.now() + LONGEST_WAIT_UNTIL_LISTED_MS; Date.now() < until; await sleep(5_000)) {
    if (runsOf("browser.yml").some((run) => isOnMain(run) && !known.has(run.id))) return console.log("GitHub lists it.");
  }
  throw new Error("GitHub took the start of the browser pass but does not list the run.");
}

const COMMANDS = {
  "app-changed"(base) {
    const changed = appChangedSince(base);
    console.error(changed ? `The app changed since ${base}.` : "Nothing the app is built from has changed.");
    console.log(`app=${changed ? "true" : ""}`);
  },
  "test-parts"() {
    const count = testPartsBeside(runsOf("browser.yml"));
    console.error(`${count} test parts; ${count === TEST_PARTS.alone ? "no" : "a"} browser pass is running or waiting.`);
    console.log(`parts=${JSON.stringify(Array.from({ length: count }, (_, index) => index + 1))}`);
  },
  "start-if-due"() {
    const passes = runsOf("browser.yml");
    return startIf(whetherPassIsDue({ passes, appChangedSince, now: Date.now() }), passes);
  },
  "clock"() {
    const passes = runsOf("browser.yml");
    return startIf(whetherClockStartsPass({ mainRuns: runsOf("main.yml"), passes, appChangedSince, now: Date.now() }), passes);
  },
  "may-release"() {
    const why = whyNotReleased({
      commit: git("rev-parse", "HEAD"), mainRuns: runsOf("main.yml", "&branch=main&status=success"), passes: runsOf("browser.yml", "&branch=main&status=success"),
      isInHistory, appChangedSince,
    });
    if (why) {
      console.error(`::error::${why.replaceAll("\n", "%0A")}`);
      process.exitCode = 1;
    } else console.log("The full run and the browser pass are green on this app.");
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [name, base] = process.argv.slice(2);
  if (!Object.hasOwn(COMMANDS, name ?? "") || (name === "app-changed") !== Boolean(base)) {
    console.error("usage: browser-pass.mjs app-changed <commit> | test-parts | start-if-due | clock | may-release");
    process.exit(2);
  }
  await COMMANDS[name](base);
}
