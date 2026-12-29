import { appendFileSync } from "node:fs";
import { createVitest } from "vite-plus/test/node";
import { loadShardWeights, planShards, secondsBy, weightKey } from "./duration-sequencer.ts";
import { stepsFrom } from "./import-graph.ts";
import { nearestTests } from "./nearest-tests.ts";

const SECONDS_PER_PART = 2100;
const LOADING_SECONDS_PER_FILE = 1.2;
const PART_COUNTS = [1, 2, 4, 8];

const names = process.argv.slice(2);
const changed = names.slice(0, names.indexOf("--"));
const together = names.slice(names.indexOf("--") + 1);
const vitest = await createVitest("test", { run: true, watch: false });
const { root } = vitest.config;
const tests = (await vitest.globTestSpecifications()).map((spec) => weightKey(root, spec.moduleId) ?? spec.moduleId);
await vitest.close();

const weights = loadShardWeights(root);
const files = nearestTests({ tests, steps: stepsFrom(changed), together, secondsOf: secondsBy(weights) });
const [testSeconds] = planShards(files, weights, 1).loads;
const seconds = testSeconds + files.length * LOADING_SECONDS_PER_FILE;
const count = files.length === 0 ? 0 : PART_COUNTS.find((parts) => seconds / parts <= SECONDS_PER_PART) ?? PART_COUNTS.at(-1);
const parts = JSON.stringify(Array.from({ length: count ?? 0 }, (_, i) => i + 1));

console.log(`${files.length} test files, ~${Math.round(seconds)}s recorded, parts: ${parts}`);
appendFileSync(process.env.GITHUB_OUTPUT ?? "/dev/stdout", `parts=${parts}\nfiles=${files.join(" ")}\n`);
