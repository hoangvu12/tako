import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig, mergeConfig } from "vite-plus";
import { durationShards } from "./scripts/testing/duration-sequencer.ts";
import { FILES_AT_ONCE, hostTimeout } from "./apps/server/testing/host-timeout.ts";
import web from "./apps/web/vite.config.ts";
import { RULE_TESTS } from "./scripts/testing/rule-tests.ts";

const root = fileURLToPath(new URL(".", import.meta.url));

const include = [
  "apps/server/**/*.test.ts",
  "apps/desktop/**/*.test.mjs",
  "apps/web/src/**/*.test.ts",
  "packages/shared/**/*.test.ts",
  "apps/companion/**/*.test.ts",
  "scripts/**/*.test.mjs",
  "scripts/**/*.test.ts",
];
const FROM_OUTSIDE = "tests/**/*.test.ts";

export default mergeConfig(
  web,
  defineConfig({
    root,
    plugins: [durationShards()],
    test: {
      environment: "node",
      include: [...include, FROM_OUTSIDE],
      exclude: [...configDefaults.exclude, ...(process.env.TAKO_VITEST_SUBSET === "changed" ? RULE_TESTS.map((path) => path.endsWith("/") ? `${path}**` : path) : [])],
      globalSetup: "scripts/testing/compile-cache-for-this-run.ts",
      setupFiles: ["apps/server/testing/setup.ts", "apps/web/src/testing/all-locales.ts", "apps/web/src/testing/quiet-canceled-animations.ts", "apps/web/src/testing/clear-exit-ghosts.ts"],
      fileParallelism: FILES_AT_ONCE > 1,
      maxWorkers: FILES_AT_ONCE,
      runner: "./scripts/testing/ci-retry-runner.ts",
      testTimeout: hostTimeout(20_000),
      hookTimeout: hostTimeout(30_000),
      projects: [
        { extends: true, test: { name: "app", exclude: [FROM_OUTSIDE] } },
        { extends: false, root, test: { name: "from-outside", include: [FROM_OUTSIDE], maxWorkers: FILES_AT_ONCE, testTimeout: 20_000, hookTimeout: 20_000 } },
      ],
    },
  }),
);
