import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createVitest } from "vite-plus/test/node";
import { loadShardWeights, weightKey } from "./duration-sequencer.ts";
import { mapped, type TestNumber } from "../../tests/map/map.ts";
import { partsFor, testsAround } from "./ready-tests.ts";

const BASIC_TESTS: readonly TestNumber[] = ["T-F7", "T-F1", "T-F2", "T-F4", "T-G2"];

const names = process.argv.slice(2);
const changed = names.slice(0, names.indexOf("--"));
const together = names.slice(names.indexOf("--") + 1);
const vitest = await createVitest("test", { run: true, watch: false });
const { root } = vitest.config;
const tests = (await vitest.globTestSpecifications()).map((spec) => weightKey(root, spec.moduleId) ?? spec.moduleId);
await vitest.close();

const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
const versionBefore = git("merge-base", process.env.BASE!, "HEAD").trim();
const before = (file: string) => git("show", `${versionBefore}:${file}`);
const after = (file: string) => readFileSync(join(root, file), "utf8");

const linesOf = (file: string) => Object.keys(mapped).filter((number) => mapped[number]!.code.some((start) => file.startsWith(start)));
const isServerCode = (file: string) => file.startsWith("apps/server/") && file.endsWith(".ts") && !/\/testing\/|\.test\.ts$/.test(file);
const serverCodeOfNoLine = changed.filter((file) => isServerCode(file) && linesOf(file).length === 0);
const numbers = [...changed.flatMap(linesOf), ...(serverCodeOfNoLine.length > 0 ? BASIC_TESTS : [])];
const fromOutside = tests.filter((file) => file.startsWith("tests/"));
const fitting = fromOutside.filter((file) => numbers.some((number) => after(file).includes(`"${number}"`)));
const newTests = fromOutside.filter((file) => changed.includes(file));
const onChangedBase = changed.some((file) => file.startsWith("tests/base/")) ? fromOutside.filter((file) => !newTests.includes(file)) : [];

const weights = loadShardWeights(root);
const { files, language } = testsAround({ tests, changed, together: [...together, ...fitting], weights, before, after });
const { seconds, count } = partsFor(files, weights);
const parts = JSON.stringify(Array.from({ length: count }, (_, i) => i + 1));

if (serverCodeOfNoLine.length > 0) console.log(`No line of tests/map/map.ts names ${serverCodeOfNoLine.join(", ")}, so the basic tests run: ${BASIC_TESTS.join(", ")}`);
console.log(`Languages: ${language}`);
console.log(`${files.length} test files, ~${Math.round(seconds)}s recorded, parts: ${parts}`);
appendFileSync(process.env.GITHUB_OUTPUT ?? "/dev/stdout", `parts=${parts}\nfiles=${files.join(" ")}\nbefore=${versionBefore}\nnew-tests=${newTests.join(" ")}\non-changed-base=${onChangedBase.join(" ")}\n`);
