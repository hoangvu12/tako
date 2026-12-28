import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isCounted, sizeProblem } from "./file-size-limits.mjs";

const LOCALES = "apps/web/src/locales";
const HASHES = `${LOCALES}/source-hashes.json`;
const NOT_MOVED = "scripts/server-data/not-moved.json";
const REACHES_UP = "scripts/design-system/reaches-up.json";
const HAND_WRITTEN = "scripts/testing/hand-written-controls.json";
const EXEMPT = "scripts/server-data/rule.ts";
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

function missingGerman(read) {
  const german = JSON.parse(read(`${LOCALES}/de.json`));
  return Object.keys(JSON.parse(read(`${LOCALES}/en.json`)))
    .filter((key) => key.startsWith("server.") && !Object.hasOwn(german, key))
    .map((key) => `${LOCALES}/de.json: no German line for ${key}`);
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

function newlyReachingUp(readBase, read, oldNameOf) {
  const [before, after] = [readBase, read].map((from) => JSON.parse(from(REACHES_UP)).parts);
  return after
    .filter((file) => !before.includes(oldNameOf(file)))
    .map((file) => `${REACHES_UP}: ${file} was not on the list; an atom or molecule takes plain values and imports no organism and no page state`);
}

function moreHandWritten(readBase, read) {
  const totalOf = (from, kind) => Object.values(JSON.parse(from(HAND_WRITTEN))).reduce((sum, counts) => sum + (counts[kind] ?? 0), 0);
  return ["control", "popup"]
    .filter((kind) => totalOf(read, kind) > totalOf(readBase, kind))
    .map((kind) => `${HAND_WRITTEN}: the list of hand-written ${kind}s only gets shorter; use a part from docs/design-system.md`);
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
    ...changed.filter(isCounted).map((file) => sizeProblem(file, read(file))).filter(Boolean),
    ...(changed.some((file) => file === `${LOCALES}/en.json` || file === `${LOCALES}/de.json`) ? missingGerman(read) : []),
    ...(changed.includes(NOT_MOVED) ? movedBack(reader(base), read, oldNames(base, commit)) : []),
    ...(changedSinceMain(REACHES_UP) ? newlyReachingUp(reader(base), read, oldNames(base, commit)) : []),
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
