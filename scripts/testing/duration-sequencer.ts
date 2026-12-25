import { readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { BaseSequencer, type TestSpecification } from "vite-plus/test/node";

const E2E = /\.e2e\.test\.[cm]?[jt]s$/;

export const SHARD_WEIGHTS_FILE = "scripts/testing/vitest-shard-weights.json";

const UNLISTED_SECONDS = 1;

export type ShardWeights = Readonly<Record<string, number>>;
/** Each CI platform's own seconds: a file's share of a Windows run is not its share of a Linux run. */
export type PlatformShardWeights = Readonly<Partial<Record<"linux" | "win32" | "darwin", ShardWeights>>>;

export function loadPlatformShardWeights(root: string): PlatformShardWeights {
  return JSON.parse(readFileSync(path.join(root, SHARD_WEIGHTS_FILE), "utf8")) as PlatformShardWeights;
}

/** A platform without seconds of its own is weighed by Linux's. */
export function loadShardWeights(root: string, platform: NodeJS.Platform = process.platform): ShardWeights {
  const weights = loadPlatformShardWeights(root);
  return (platform === "linux" || platform === "win32" || platform === "darwin" ? weights[platform] : undefined) ?? weights.linux ?? {};
}

// Weights are keyed by POSIX path from the repo root. On Windows vitest hands
// over forward-slash paths whose drive letter case can differ from the root's;
// path.win32.relative compares case-insensitively. A file outside the root
// gets no key and is weighed as unlisted.
export function weightKey(root: string, moduleId: string, paths: typeof path = path): string | null {
  const relative = paths.relative(root, moduleId);
  if (!relative || paths.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${paths.sep}`)) return null;
  return relative.split(paths.sep).join("/");
}

function unlistedE2eSeconds(weights: ShardWeights): number {
  const e2e = Object.entries(weights).filter(([key]) => E2E.test(key)).map(([, seconds]) => seconds).sort((a, b) => a - b);
  if (e2e.length === 0) return UNLISTED_SECONDS;
  const middle = Math.floor(e2e.length / 2);
  return e2e.length % 2 ? e2e[middle] : (e2e[middle - 1] + e2e[middle]) / 2;
}

export function planShards(keys: readonly string[], weights: ShardWeights, count: number) {
  const e2eSeconds = unlistedE2eSeconds(weights);
  const seconds = keys.map((key) => Object.hasOwn(weights, key) ? weights[key] : E2E.test(key) ? e2eSeconds : UNLISTED_SECONDS);
  const order = keys.map((_, i) => i)
    .sort((a, b) => seconds[b] - seconds[a] || (keys[a] < keys[b] ? -1 : keys[a] > keys[b] ? 1 : 0));
  const loads = Array.from({ length: count }, () => 0);
  const shardOf: number[] = [];
  for (const i of order) {
    let target = 0;
    for (let shard = 1; shard < count; shard++) if (loads[shard] < loads[target]) target = shard;
    loads[target] += seconds[i];
    shardOf[i] = target;
  }
  return { shardOf, loads };
}

export class DurationSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { root, shard } = this.ctx.config;
    if (!shard) return super.sort(files);
    const weights = loadShardWeights(root);
    const e2eSeconds = unlistedE2eSeconds(weights);
    const seconds = (spec: TestSpecification) => {
      const key = weightKey(root, spec.moduleId) ?? spec.moduleId;
      return weights[key] ?? (E2E.test(key) ? e2eSeconds : UNLISTED_SECONDS);
    };
    return files.sort((a, b) => seconds(b) - seconds(a));
  }

  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { root, shard } = this.ctx.config;
    if (!shard) return files;
    const weights = loadShardWeights(root);
    const keys = files.map((spec) => weightKey(root, spec.moduleId) ?? spec.moduleId);
    const { shardOf, loads } = planShards(keys, weights, shard.count);
    const mine = files.filter((_, i) => shardOf[i] === shard.index - 1);
    const listed = Object.keys(weights).length;
    const found = keys.filter((key) => Object.hasOwn(weights, key)).length;
    this.ctx.logger.log(
      `duration-sequencer: shard ${shard.index}/${shard.count} runs ${mine.length} of ${files.length} files, ` +
      `~${Math.round(loads[shard.index - 1])}s recorded; ${found} of ${listed} weighted files found`,
    );
    const runsWholeSuite = !process.env.TAKO_VITEST_SUBSET;
    if (process.env.GITHUB_ACTIONS === "true" && runsWholeSuite && found < listed * 0.9) {
      this.ctx.logger.log(
        `::warning title=duration-sequencer::Only ${found} of ${listed} weighted test files were found, so shards fall ` +
        `back to about equal file counts. Check ${SHARD_WEIGHTS_FILE} against the test file paths.`,
      );
    }
    return mine;
  }
}

// Vitest picks its random order for --sequence.shuffle.files only when the config names no sequencer, so this one is
// set once the run's options are known, in place of the default order alone.
export function durationShards(): Plugin {
  return {
    name: "duration-shards",
    configureVitest({ vitest }) {
      if (vitest.config.sequence.sequencer === BaseSequencer) vitest.config.sequence.sequencer = DurationSequencer;
    },
  };
}
