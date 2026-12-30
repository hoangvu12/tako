// tsc's project build and the server project need more old-space heap than Node gives by default on a
// machine that reports less memory: with that default (about 2 GB) the run dies with exit 134, "heap out
// of memory", before a single type error is printed. The dev commands raise it to what the same work
// takes, the way the packaged builds already do.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { totalmem } from "node:os";
import { pathToFileURL } from "node:url";

export const HEAP_MB = 4096;
export const MEMORY_FOR_TWO_MB = 12_000;
export const SIDE_BY_SIDE = [
  [["-b"], ["-p", "apps/server/tsconfig.sources.json"]],
  [["-p", "apps/server/tsconfig.tests-top.json"], ["-p", "apps/server/tsconfig.tests-nested.json"], ["-p", "tests/tsconfig.json"]],
];

export function nodeOptionsFor(existing = "") {
  const asked = Number(/--max-old-space-size=(\d+)/.exec(existing)?.[1] ?? 0);
  const rest = existing.replace(/--max-old-space-size=\d+/, "").trim();
  return `--max-old-space-size=${Math.max(HEAP_MB, asked)}${rest ? ` ${rest}` : ""}`;
}

const runToEnd = (file, args, options) => new Promise((ended, failed) => {
  spawn(file, args, options).on("error", failed).on("close", (status) => ended(status ?? 1));
});

export async function typecheck({ env = process.env, run = runToEnd, memoryMb = totalmem() / 2 ** 20 } = {}) {
  const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
  const childEnv = { ...env, NODE_OPTIONS: nodeOptionsFor(env.NODE_OPTIONS) };
  const oneAfterAnother = async (passes) => {
    for (const args of passes) {
      const status = await run(process.execPath, [tsc, ...args], { stdio: "inherit", env: childEnv });
      if (status !== 0) return status;
    }
    return 0;
  };
  const statuses = await Promise.all((memoryMb >= MEMORY_FOR_TWO_MB ? SIDE_BY_SIDE : [SIDE_BY_SIDE.flat()]).map(oneAfterAnother));
  return statuses.find((status) => status !== 0) ?? 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await typecheck());
