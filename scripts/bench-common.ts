// What the bench scripts share: statistics, the UI build, and a server on the fake engine in its own data folder.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { InlineConfig } from "vite";

const ROOT = join(import.meta.dirname, "..");

/** What a page's storage holds so a new profile opens straight into the chat. */
export const STORAGE = { "tako-analytics-opt-out": "1", "tako-email-gate": "skipped", "grok-move-2026-11": "1" };

export const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;

const ascending = (samples: number[]) => samples.filter(Number.isFinite).sort((a, b) => a - b);
/** Of an even count, the lower of the middle two. */
export const medianLow = (samples: number[]) => { const sorted = ascending(samples); return sorted[Math.floor((sorted.length - 1) / 2)] ?? NaN; };
/** Of an even count, the higher of the middle two. */
export const medianHigh = (samples: number[]) => { const sorted = ascending(samples); return sorted[Math.floor(sorted.length / 2)] ?? NaN; };
/** Nearest rank: the smallest sample that at least `p` percent of the samples do not exceed. */
export const percentile = (samples: number[], p: number) => { const sorted = ascending(samples); return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? NaN; };
/** The sample just above `p` percent of the samples, one higher than `percentile` when that share is a whole number. */
export const percentileAbove = (samples: number[], p: number) => { const sorted = ascending(samples); return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? NaN; };

export async function buildApp(configFile: string, outDir: string, extra: InlineConfig = {}) {
  const { build, mergeConfig } = await import("vite");
  await build(mergeConfig({
    configFile, logLevel: "warn", mode: "production",
    build: { outDir, emptyOutDir: true, reportCompressedSize: false, chunkSizeWarningLimit: 100_000 },
  }, extra));
}

export function newDataDir(): string {
  const dir = mkdtempSync(join(process.platform === "win32" ? tmpdir() : "/tmp", "tako-bench-"));
  fillDataDir(dir, join(ROOT, "apps", "server", "testing", "fake-claude-cli.ts"));
  return dir;
}

export function fillDataDir(dir: string, cli: string) {
  mkdirSync(join(dir, "tmp"), { recursive: true });
  writeFileSync(join(dir, "config.json"), JSON.stringify({
    features: { smartSetupChoices: false },
    language: "en",
    instances: { claude: { driver: "claudeAgent", displayName: "Bench fixture", config: { cli } } },
  }, null, 2));
}

export function spawnServer(args: string[], env: NodeJS.ProcessEnv, logPath: string): ChildProcess {
  const log = openSync(logPath, "a", 0o600);
  const child = spawn(process.execPath, args, { cwd: ROOT, env, stdio: ["ignore", log, log] });
  closeSync(log);
  return child;
}

/** False when the server exited or did not answer in time. `pollMs` limits how finely a start can be timed. */
export async function becomesHealthy(child: ChildProcess, url: string, { pollMs, requestMs = 1_000, timeoutMs = 60_000 }: { pollMs: number; requestMs?: number; timeoutMs?: number }): Promise<boolean> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline && child.exitCode === null; await sleep(pollMs)) {
    if (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(requestMs) }).then((response) => response.ok, () => false)) return true;
  }
  return false;
}

export interface BotRow { id: string; threadId: string; busy?: boolean; working?: boolean; status?: string }
/** Throws after 400 reads, so a turn that hangs never leaves the next sample timed on a busy bot. */
export async function waitIdle(bots: () => Promise<BotRow[]>, botId: string, pollMs = 50) {
  for (let tries = 0; tries < 400; tries += 1) {
    const bot = (await bots()).find((candidate) => candidate.id === botId);
    if (bot && !bot.busy && !bot.working && bot.status !== "working") return;
    await sleep(pollMs);
  }
  throw new Error(`bot ${botId} never went idle`);
}
