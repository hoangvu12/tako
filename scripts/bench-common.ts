import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, writeFileSync } from "node:fs";
import { Agent, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { InlineConfig } from "vite";

const ROOT = join(import.meta.dirname, "..");

export const PAST_ONBOARDING_STORAGE = { "tako-analytics-opt-out": "1", "tako-email-gate": "skipped", "grok-move-2026-11": "1" };

export const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;

const ascending = (samples: number[]) => samples.filter(Number.isFinite).sort((a, b) => a - b);
export const medianLow = (samples: number[]) => { const sorted = ascending(samples); return sorted[Math.floor((sorted.length - 1) / 2)] ?? NaN; };
export const medianHigh = (samples: number[]) => { const sorted = ascending(samples); return sorted[Math.floor(sorted.length / 2)] ?? NaN; };
export const percentile = (samples: number[], p: number) => { const sorted = ascending(samples); return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? NaN; };
export const percentileAbove = (samples: number[], p: number) => { const sorted = ascending(samples); return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? NaN; };

export async function buildApp(configFile: string, outDir: string, extra: InlineConfig = {}) {
  const { build, mergeConfig } = await import("vite");
  await build(mergeConfig({
    configFile, logLevel: "warn", mode: "production",
    build: { outDir, emptyOutDir: true, reportCompressedSize: false, chunkSizeWarningLimit: 100_000 },
  }, extra));
}

export function newDataDir(parent = process.platform === "win32" ? tmpdir() : "/tmp"): string {
  const dir = mkdtempSync(join(parent, "tako-bench-"));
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

export const answersHealth = (url: string, requestMs = 1_000) => () =>
  fetch(`${url}/api/health`, { signal: AbortSignal.timeout(requestMs) }).then((response) => response.ok, () => false);

export async function becomesHealthy(child: ChildProcess, healthy: () => Promise<boolean>, { pollMs, timeoutMs = 60_000 }: { pollMs: number; timeoutMs?: number }): Promise<boolean> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline && child.exitCode === null; await sleep(pollMs)) {
    if (await healthy()) return true;
  }
  return false;
}

// node:http, not fetch: Node 26's fetch (undici) on a reused connection here sometimes waits 0.2-2 s before the server
// sees the request, which no browser does.
const keepAlive = new Agent({ keepAlive: true });
export const askJson = (origin: string, method: string, path: string, body?: unknown) => new Promise<any>((resolve, reject) => {
  const text = body === undefined ? undefined : JSON.stringify(body);
  const asked = request(`${origin}${path}`, { method, agent: keepAlive, headers: { "content-type": "application/json", origin, ...(text ? { "content-length": Buffer.byteLength(text) } : {}) } }, (response) => {
    const chunks: Buffer[] = [];
    response.on("data", (chunk: Buffer) => chunks.push(chunk));
    response.on("end", () => {
      const said = Buffer.concat(chunks).toString();
      if ((response.statusCode ?? 500) >= 400) reject(new Error(`${method} ${path}: ${response.statusCode} ${said.slice(0, 300)}`));
      else resolve(said ? JSON.parse(said) : null);
    });
  });
  asked.on("error", reject);
  asked.end(text);
});

export interface BotRow { id: string; threadId: string; busy?: boolean; working?: boolean; status?: string }
export async function goesIdle(bots: () => Promise<BotRow[]>, botId: string, { pollMs = 50, reads = 400 } = {}): Promise<boolean> {
  for (let tries = 0; tries < reads; tries += 1) {
    const bot = (await bots()).find((candidate) => candidate.id === botId);
    if (bot && !bot.busy && !bot.working && bot.status !== "working") return true;
    await sleep(pollMs);
  }
  return false;
}
