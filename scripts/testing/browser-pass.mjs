import { execFile, execFileSync, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const APP = [
  "apps", "packages", "scripts", "skills", "deploy", "build", "third_party", "docs", "README.md", "LICENSE",
  "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.json", "vite.config.ts", "vitest.config.ts", "agent-browser.json", ".gitattributes",
  ".github/actions", ".github/workflows/main.yml", ".github/workflows/ready.yml", ".github/workflows/browser.yml", ".github/workflows/browser-clock.yml",
];
const HOURS_BETWEEN_PASSES = 6;
const MOST_FILES_GITHUB_COMPARES = 300;
const LONGEST_WAIT_UNTIL_LISTED_MS = 120_000;
const START_A_PASS = "gh workflow run browser.yml --ref main -R hoangvu12/tako";

export const TEST_PARTS = { alone: 14, besideAPass: 9 };

const isGreen = ({ conclusion }) => conclusion === "success";
const isOpen = ({ status }) => status !== "completed";
const isOnMain = ({ branch }) => branch === "main";
const short = (commit) => commit.slice(0, 10);

const isInApp = (path) => APP.some((part) => path === part || path.startsWith(`${part}/`));

const isInHistoryOfNewer = ({ status }) => status === "ahead" || status === "identical";

export function whetherComparedAppChanged(compared) {
  const isWholeDifference = isInHistoryOfNewer(compared) && compared.files.length < MOST_FILES_GITHUB_COMPARES;
  return !isWholeDifference || compared.files.flat().some(isInApp);
}

export function testPartsBeside({ passes, isPassDue }) {
  return isPassDue || passes.some(isOpen) ? TEST_PARTS.besideAPass : TEST_PARTS.alone;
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
  if (mainRuns.some((run) => isOnMain(run) && isOpen(run))) return { isDue: false, why: "a run of main.yml is running or waiting, and asks by itself as it starts" };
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

const COMPARED = "{status, files: [.files[]? | [.filename, .previous_filename // empty]]}";
const askGitHubToCompare = (older, newer) =>
  JSON.parse(execFileSync("gh", ["api", `repos/{owner}/{repo}/compare/${older}...${newer}?per_page=1`, "--jq", COMPARED], { encoding: "utf8", stdio: "pipe" }));
function compareOnGitHub(older, newer) {
  try {
    return askGitHubToCompare(older, newer);
  } catch ({ message }) {
    console.error(`GitHub could not compare ${older} with ${newer}, so the app counts as changed: ${message}`);
    return { status: "not compared", files: [] };
  }
}
const appChangedOnMainSince = (commit) => whetherComparedAppChanged(compareOnGitHub(commit, "main"));

const FIELDS = "[.workflow_runs[] | {id, commit: .head_sha, branch: .head_branch, status, conclusion, created: .created_at}]";
async function runsOf(workflow, only = "") {
  const { stdout } = await promisify(execFile)("gh", ["api", `repos/{owner}/{repo}/actions/workflows/${workflow}/runs?per_page=100${only}`, "--jq", FIELDS], { encoding: "utf8" });
  return JSON.parse(stdout);
}
const greenRunsOnMain = (workflow) => runsOf(workflow, "&branch=main&status=success");

function beforeMainWasChecked(head) {
  const path = `repos/{owner}/{repo}/commits?path=.github/workflows/main.yml&sha=${head}&per_page=100`;
  return `${execFileSync("gh", ["api", path, "--jq", ".[-1].sha"], { encoding: "utf8" }).trim()}^1`;
}

function sinceLastGreen(green, head) {
  if (green) {
    const compared = compareOnGitHub(green.commit, head);
    if (isInHistoryOfNewer(compared)) return { base: green.commit, appChanged: whetherComparedAppChanged(compared) };
  }
  const base = green ? `${head}^1` : beforeMainWasChecked(head);
  return { base, appChanged: whetherComparedAppChanged(compareOnGitHub(base, head)) };
}

async function askAsTheClock(appChangedSince) {
  const [mainRuns, passes] = await Promise.all([runsOf("main.yml"), runsOf("browser.yml")]);
  return { passes, due: whetherClockStartsPass({ mainRuns, passes, appChangedSince, now: Date.now() }) };
}

async function startIf({ isDue, why }, passes) {
  console.error(`${isDue ? "Starting a browser pass" : "No browser pass"}: ${why}.`);
  if (!isDue) return;
  execFileSync("gh", ["workflow", "run", "browser.yml", "--ref", "main", "-f", "at-once=5"], { stdio: ["ignore", process.stderr, "inherit"] });
  const known = new Set(passes.map(({ id }) => id));
  for (const until = Date.now() + LONGEST_WAIT_UNTIL_LISTED_MS; Date.now() < until; await sleep(2_000)) {
    if ((await runsOf("browser.yml")).some((run) => isOnMain(run) && !known.has(run.id))) return console.error("GitHub lists it.");
  }
  throw new Error("GitHub took the start of the browser pass but does not list the run.");
}

const COMMANDS = {
  async "first-job"() {
    const [[green], passes] = await Promise.all([greenRunsOnMain("main.yml"), runsOf("browser.yml")]);
    const { base, appChanged } = sinceLastGreen(green, process.env.GITHUB_SHA);
    const due = whetherPassIsDue({ passes, appChangedSince: appChangedOnMainSince, now: Date.now() });
    await startIf(due, passes).catch(({ message }) => console.error(`::warning::No browser pass was started: ${message.replaceAll("\n", "%0A")}`));
    const parts = Array.from({ length: testPartsBeside({ passes, isPassDue: due.isDue }) }, (_, index) => index + 1);
    const outputs = `base=${base}\napp=${appChanged ? "true" : ""}\nparts=${JSON.stringify(parts)}`;
    console.error(outputs);
    console.log(outputs);
  },
  async "clock"() {
    const { passes, due } = await askAsTheClock(appChangedOnMainSince);
    await startIf(due, passes);
  },
  async "is-due"() {
    const { due } = await askAsTheClock((commit) => whetherComparedAppChanged(askGitHubToCompare(commit, "main")));
    console.log(JSON.stringify(due));
  },
  async "may-release"() {
    const [mainRuns, passes] = await Promise.all([greenRunsOnMain("main.yml"), greenRunsOnMain("browser.yml")]);
    const why = whyNotReleased({ commit: git("rev-parse", "HEAD"), mainRuns, passes, isInHistory, appChangedSince });
    if (why) {
      console.error(`::error::${why.replaceAll("\n", "%0A")}`);
      process.exitCode = 1;
    } else console.log("The full run and the browser pass are green on this app.");
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const name = process.argv[2] ?? "";
  if (!Object.hasOwn(COMMANDS, name)) {
    console.error("usage: browser-pass.mjs first-job | clock | is-due | may-release");
    process.exit(2);
  }
  await COMMANDS[name]();
}
