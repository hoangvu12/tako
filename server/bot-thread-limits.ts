// How many threads one bot runs at once.
import { totalmem } from "node:os";

import { engineMemory } from "./engine-memory.ts";

export const MAX_CONCURRENT_BOT_THREADS = 16;
const DEFAULT_THREADS_FLOOR = 3, BYTES_PER_DEFAULT_THREAD = 2 * 1024 ** 3;

/** Where the memory gate runs it decides, so only the ceiling applies; elsewhere nothing protects the machine. */
export interface BotThreadsHost { memoryGate: boolean; totalBytes: number }
type SavedThreads = { threads?: { maxConcurrentPerBot?: number } };

export const botThreadsHost = (): BotThreadsHost => ({ memoryGate: engineMemory.enabled, totalBytes: totalmem() });

export function defaultBotThreads(host: BotThreadsHost = botThreadsHost()): number {
  if (host.memoryGate) return MAX_CONCURRENT_BOT_THREADS;
  return Math.min(MAX_CONCURRENT_BOT_THREADS, Math.max(DEFAULT_THREADS_FLOOR, Math.round(host.totalBytes / BYTES_PER_DEFAULT_THREAD)));
}

export function maxConcurrentBotThreads(cfg: SavedThreads, host: BotThreadsHost = botThreadsHost()): number {
  return cfg.threads?.maxConcurrentPerBot ?? defaultBotThreads(host);
}

export function botThreadLimitText(cfg: SavedThreads, host: BotThreadsHost = botThreadsHost()): string {
  return `this bot has reached its limit of ${maxConcurrentBotThreads(cfg, host)} parallel threads: wait for one to finish`;
}
