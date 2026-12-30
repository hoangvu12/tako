import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isCounted, sizeProblem } from "./file-size-limits.mjs";

const LOCALES = "apps/web/src/locales";
const HASHES = `${LOCALES}/source-hashes.json`;
const NOT_MOVED = "scripts/server-data/not-moved.json";
const HAND_WRITTEN = "scripts/testing/hand-written-controls.json";
const EXEMPT = "scripts/server-data/rule.ts";
const SERVER_CODE = /^(?:apps\/server|packages\/shared)\/.*\.ts$/;
const CAST_TO_A_LINE = /\bas (?:AppText|ServerLineKey|PlaceLabel|SettingLabel|ActionLabel)\b/;
const RULE_LIST = "scripts/testing/rule-tests.ts";
const TEST_ENDING = /\.(?:(?:integration|e2e)\.test|node-test|test|spec)\.[cm]?[jt]sx?$/;
const WELCOME = /^tests\/(?:integration\/[^/]+\.integration|whole-app\/[^/]+\.e2e)\.test\.ts$/;
const options = { encoding: "utf8", maxBuffer: 1 << 28 };
const git = (...args) => execFileSync("git", args, options);

function fetchContentsAtOnce(base, commit) {
  git("diff", "--shortstat", base, commit);
}

function leftoverMarkers(base, commit) {
  const { stdout } = spawnSync("git", ["diff", "--check", base, commit], options);
  return stdout.split("\n").filter((line) => line.endsWith(": leftover conflict marker"));
}

function oldNames(base, commit) {
  const renames = git("diff", "--name-status", "-z", "-M", "-l0", "--diff-filter=R", base, commit).matchAll(/R\d+\0([^\0]+)\0([^\0]+)\0/g);
  const oldNameOf = new Map([...renames].map(([, from, to]) => [to, from]));
  return (file) => oldNameOf.get(file) ?? file;
}

const endingOf = (file) => TEST_ENDING.exec(file)?.[0];

const namesOfTests = (text) => [...text.matchAll(/\b(?:it|test)(?:\.\w+)*\(\s*(["'`])(.+?)\1\s*,/g)].map(([, , name]) => name);

function namesOfOldTests(base, commit) {
  const touched = git("diff", "--name-only", "--no-renames", "--diff-filter=MD", "-z", base, commit).split("\0").filter(endingOf);
  return new Set(touched.flatMap((file) => namesOfTests(git("show", `${base}:${file}`))));
}

function newTestFiles(base, commit, read) {
  const added = git("diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", base, commit).split("\0")
    .filter((file) => endingOf(file) && !WELCOME.test(file));
  if (added.length === 0) return [];
  const oldNameOf = oldNames(base, commit);
  const rules = [...read(RULE_LIST).matchAll(/"([^"]+)"/g)].map(([, path]) => path);
  const isRule = (file) => rules.some((rule) => rule.endsWith("/") ? file.startsWith(rule) : file === rule);
  const isMoved = (file) => oldNameOf(file) !== file && endingOf(oldNameOf(file)) === endingOf(file);
  const oldTests = namesOfOldTests(base, commit);
  const isSplitOff = (file) => {
    const names = namesOfTests(read(file));
    return names.length > 0 && names.every((name) => oldTests.has(name));
  };
  return added.filter((file) => !isRule(file) && !isMoved(file) && !isSplitOff(file))
    .map((file) => `${file}: no new test here, and no new unit test anywhere; try your change for real, and only where a person would notice the fault extend or add tests/integration/<feature>.integration.test.ts or tests/whole-app/<feature>.e2e.test.ts (docs/development.md, Tests)`);
}

function missingGerman(read) {
  const german = JSON.parse(read(`${LOCALES}/de.json`));
  return Object.keys(JSON.parse(read(`${LOCALES}/en.json`)))
    .filter((key) => key.startsWith("server.") && !Object.hasOwn(german, key))
    .map((key) => `${LOCALES}/de.json: no German line for ${key}`);
}

function castLines(file, text) {
  return text.split("\n").flatMap((line, index) => CAST_TO_A_LINE.test(line)
    ? [`${file}:${index + 1}: a cast hides a line that is not on the server's list (apps/server/server-line-keys.ts); type the name instead`] : []);
}

function earlyHashes(readBase, read) {
  const version = (text) => JSON.parse(text).version;
  if (version(readBase("package.json")) !== version(read("package.json"))) return [];
  const [before, after] = [readBase(HASHES), read(HASHES)].map((text) => JSON.parse(text).locales);
  const english = JSON.parse(read(`${LOCALES}/en.json`));
  const current = (key) => createHash("sha256").update(english[key] ?? "").digest("hex");
  const refreshed = (code, key) => before[code]?.[key] !== undefined && before[code][key] !== current(key) && after[code]?.[key] === current(key);
  const movedWithItsKey = (code, key) => Object.hasOwn(english, key)
    ? Object.entries(before[code] ?? {}).some(([old, hash]) => !Object.hasOwn(english, old) && hash === after[code]?.[key])
    : after[code]?.[key] === undefined;
  const early = [...new Set([...Object.keys(before), ...Object.keys(after)])].some((code) =>
    [...new Set([...Object.keys(before[code] ?? {}), ...Object.keys(after[code] ?? {})])]
      .some((key) => before[code]?.[key] !== after[code]?.[key] && !refreshed(code, key) && !movedWithItsKey(code, key)));
  return early ? [`${HASHES}: hashes are recorded at a release only; take main's file back (git checkout <main> -- ${HASHES})`] : [];
}

function movedBack(readBase, read, oldNameOf) {
  const [before, after] = [readBase, read].map((from) => JSON.parse(from(NOT_MOVED)).reads);
  const exempt = readBase(EXEMPT);
  return after
    .filter((file) => !before.includes(oldNameOf(file)) && !exempt.includes(`"${oldNameOf(file)}"`))
    .map((file) => `${NOT_MOVED}: ${file} was not on the list of reads; it reads and writes through apps/web/src/state/server-data/`);
}

function moreHandWritten(readBase, read) {
  const totalOf = (from, kind) => Object.values(JSON.parse(from(HAND_WRITTEN))).reduce((sum, counts) => sum + (counts[kind] ?? 0), 0);
  return ["control", "popup"]
    .filter((kind) => totalOf(read, kind) > totalOf(readBase, kind))
    .map((kind) => `${HAND_WRITTEN}: the list of hand-written ${kind}s only gets shorter; use a part from docs/design-system.md`);
}

const PAGE_STYLES = /^apps\/web\/src\/.*\.(tsx?|css)$/;
const RECHECKS_THE_PAGE = [
  [/\b(?:group|peer)-(?:not-)?has-[\w[(][^\s"'`]*/, "a named variant in apps/web/src/styles.css keeps the condition on the element itself, like group-menu-open"],
  [/\*[\s_]*\+[\s_]*\*(?:\s*[\]{,):]|$)/, "put the class on the items themselves, like not-first:-ms-1"],
  [/:has\((?:[^{}()]|\([^{}()]*\))*\)[\s_]*>[\s_]*:first-child(?:\s*[\]{,]|$)/, "give the child an attribute and select that"],
];

function recheckedPages(file, text) {
  return text.split("\n").flatMap((line, index) => RECHECKS_THE_PAGE
    .filter(([shape]) => shape.test(line))
    .map(([shape, instead]) => `${file}:${index + 1}: ${line.match(shape)[0]} makes Chrome recheck the whole page on every change; ${instead}`));
}

function onlyFirstCommit(commit) {
  const first = git("rev-list", "--max-parents=0", commit).trim().split("\n");
  return first.length === 1 ? first[0] : undefined;
}

export function problemsOf(main, commit) {
  if (onlyFirstCommit(commit) === undefined || onlyFirstCommit(commit) !== onlyFirstCommit(main)) return [`${commit}: this history does not begin at main's first commit; start the branch again from main`];
  const base = git("merge-base", main, commit).trim();
  const changed = git("diff", "--name-only", "--no-renames", "--diff-filter=d", "-z", base, commit).split("\0").filter(Boolean);
  const reader = (rev) => (file) => git("show", `${rev}:${file}`);
  const read = reader(commit);
  const changedSinceMain = (file) => changed.includes(file) && spawnSync("git", ["cat-file", "-e", `${base}:${file}`]).status === 0;
  fetchContentsAtOnce(base, commit);
  const problems = leftoverMarkers(base, commit);
  if (problems.length > 0) return problems;
  return [
    ...newTestFiles(base, commit, read),
    ...changed.filter(isCounted).map((file) => sizeProblem(file, read(file))).filter(Boolean),
    ...changed.filter((file) => PAGE_STYLES.test(file)).flatMap((file) => recheckedPages(file, read(file))),
    ...changed.filter((file) => SERVER_CODE.test(file)).flatMap((file) => castLines(file, read(file))),
    ...(changed.some((file) => file === `${LOCALES}/en.json` || file === `${LOCALES}/de.json`) ? missingGerman(read) : []),
    ...(changed.includes(NOT_MOVED) ? movedBack(reader(base), read, oldNames(base, commit)) : []),
    ...(changedSinceMain(HAND_WRITTEN) ? moreHandWritten(reader(base), read) : []),
    ...(changed.includes(HASHES) ? earlyHashes(reader(base), read) : []),
  ];
}

if (import.meta.main) {
  const [main, commit] = process.argv.slice(2);
  const problems = problemsOf(main, commit);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}
