// How many threads one bot runs at once.
import { totalmem } from "node:os";

export const MAX_CONCURRENT_BOT_THREADS = 16;
const DEFAULT_THREADS_FLOOR = 3, BYTES_PER_DEFAULT_THREAD = 2 * 1024 ** 3;

type SavedThreads = { threads?: { maxConcurrentPerBot?: number } };

export function defaultBotThreads(totalBytes: number = totalmem()): number {
  return Math.min(MAX_CONCURRENT_BOT_THREADS, Math.max(DEFAULT_THREADS_FLOOR, Math.round(totalBytes / BYTES_PER_DEFAULT_THREAD)));
}

export function maxConcurrentBotThreads(cfg: SavedThreads, totalBytes: number = totalmem()): number {
  return cfg.threads?.maxConcurrentPerBot ?? defaultBotThreads(totalBytes);
}

export function botThreadLimitText(cfg: SavedThreads, totalBytes: number = totalmem()): string {
  return `this bot has reached its limit of ${maxConcurrentBotThreads(cfg, totalBytes)} parallel threads: wait for one to finish`;
}
