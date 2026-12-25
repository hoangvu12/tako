import { appendFileSync } from "node:fs";
import { createVitest } from "vite-plus/test/node";
import { loadShardWeights, planShards, weightKey } from "./duration-sequencer.ts";

const SECONDS_PER_PART = 1100;
const PART_COUNTS = [1, 2, 4, 8];

const vitest = await createVitest("test", { run: true, watch: false, related: process.argv.slice(2) });
const { root } = vitest.config;
const files = (await vitest.getRelevantTestSpecifications()).map((spec) => weightKey(root, spec.moduleId) ?? spec.moduleId).sort();
await vitest.close();

const [seconds] = planShards(files, loadShardWeights(root), 1).loads;
const count = files.length === 0 ? 0 : PART_COUNTS.find((parts) => seconds / parts <= SECONDS_PER_PART) ?? PART_COUNTS.at(-1);
const parts = JSON.stringify(Array.from({ length: count ?? 0 }, (_, i) => i + 1));

console.log(`${files.length} test files, ~${Math.round(seconds)}s recorded, parts: ${parts}`);
appendFileSync(process.env.GITHUB_OUTPUT ?? "/dev/stdout", `parts=${parts}\nfiles=${files.join(" ")}\n`);
