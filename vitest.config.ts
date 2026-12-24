import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig, mergeConfig } from "vite-plus";
import { durationShards } from "./scripts/testing/duration-sequencer.ts";
import { hostE2eOnly, portableE2eFiles } from "./scripts/testing/host-e2e.ts";
import { hostTimeout } from "./apps/server/testing/host-timeout.ts";
import web from "./apps/web/vite.config.ts";
import { RULE_TESTS } from "./scripts/testing/rule-tests.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const workers = Number(process.env.DUSK_VITEST_WORKERS) || 1;

const include = [
  "apps/server/**/*.test.ts",
  "apps/desktop/**/*.test.mjs",
  "apps/web/src/**/*.test.ts",
  "packages/shared/**/*.test.ts",
  "apps/companion/**/*.test.ts",
  "scripts/**/*.test.mjs",
  "scripts/**/*.test.ts",
];

export default mergeConfig(
  web,
  defineConfig({
    root,
    plugins: [durationShards()],
    test: {
      environment: "node",
      include,
      exclude: [...configDefaults.exclude, ...(hostE2eOnly() ? portableE2eFiles(root, include) : []), ...(process.env.DUSK_VITEST_SUBSET === "changed" ? RULE_TESTS.map((path) => path.endsWith("/") ? `${path}**` : path) : [])],
      setupFiles: ["apps/server/testing/setup.ts", "apps/web/src/testing/all-locales.ts", "apps/web/src/testing/quiet-canceled-animations.ts", "apps/web/src/testing/clear-exit-ghosts.ts"],
      fileParallelism: workers > 1,
      maxWorkers: workers,
      runner: "./scripts/testing/ci-retry-runner.ts",
      testTimeout: hostTimeout(20_000),
      hookTimeout: hostTimeout(30_000),
    },
  }),
);
