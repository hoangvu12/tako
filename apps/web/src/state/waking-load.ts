import { cloudAsleep, cloudWaking } from "../lib/cloud-power";
import { ApiError } from "./api";

/** The hosted cloud service gives up waking a cloud after ten minutes. */
export const WAKING_LOAD_MS = 10 * 60_000;

export function cloudWakingLoad(error: unknown, waking = false): boolean {
  if (cloudAsleep() || cloudWaking()) return true;
  if (waking && globalThis.navigator?.onLine !== false && error instanceof DOMException && error.name === "TimeoutError") return true;
  if (!(error instanceof ApiError)) return false;
  const code = (error.body as { error?: unknown } | undefined)?.error;
  return code === "waking" || code === "asleep" || (waking && error.status === 503);
}
