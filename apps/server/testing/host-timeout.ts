import { availableParallelism } from "node:os";

const slowHost = process.platform === "win32";
export const FILES_AT_ONCE = Number(process.env.TAKO_VITEST_WORKERS) || (process.platform === "linux" ? Math.min(4, availableParallelism()) : 1);
export const HOST_TIMEOUT_FACTOR = slowHost || FILES_AT_ONCE > 1 ? 2 : 1;

export function hostTimeout(ms: number): number {
  return ms * HOST_TIMEOUT_FACTOR;
}
