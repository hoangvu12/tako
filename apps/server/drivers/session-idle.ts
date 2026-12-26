import { availableMemory, boxMemory, type BoxMemory } from "../box-memory.ts";

const DEFAULT_IDLE_MS = 10 * 60_000;
/** One warm engine and its MCP servers take 250 to 450 MB: on a box this small an idle one is soon given back, and the
 * next turn resumes its session by id. */
export const SMALL_BOX_BYTES = 1.5 * 1024 ** 3;
export const SMALL_BOX_IDLE_MS = 150_000;
const MINIMUM_IDLE_MS = 10_000;
/** setTimeout treats anything above 2^31-1 ms as 1 ms. */
const MAX_TIMER_MS = 2_147_483_647;

function usableMilliseconds(raw: string | undefined): number | null {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 && value <= MAX_TIMER_MS ? value : null;
}

export function sessionIdleMs(
  driverPrefix: string,
  env: Record<string, string | undefined> = process.env,
  boxBytes: number = boxMemory().bytes,
): number {
  const minimumMs = Math.max(
    MINIMUM_IDLE_MS,
    usableMilliseconds(
      env[`TAKO_${driverPrefix}_SESSION_IDLE_MIN_MS`] ?? env.TAKO_SESSION_IDLE_MIN_MS,
    ) ?? 0,
  );
  const configured =
    usableMilliseconds(
      env[`TAKO_${driverPrefix}_SESSION_IDLE_MS`] ?? env.TAKO_SESSION_IDLE_MS,
    ) ?? (boxBytes <= SMALL_BOX_BYTES ? SMALL_BOX_IDLE_MS : DEFAULT_IDLE_MS);
  return Math.max(minimumMs, configured);
}

const GB = 1024 ** 3;
const DESKTOP_MIN_IDLE_ENGINES = 2;
const DESKTOP_MAX_IDLE_ENGINES = 4;

export function idleEnginesAllowed(
  box: Pick<BoxMemory, "bytes">,
  availableBytes: number,
  env: Record<string, string | undefined> = process.env,
): number {
  const override = env.TAKO_MAX_IDLE_ENGINES?.trim();
  if (override === "Infinity") return Infinity;
  const parsed = Number(override);
  if (override && Number.isInteger(parsed) && parsed >= 1) return parsed;
  if (box.bytes <= SMALL_BOX_BYTES) return availableBytes < box.bytes / 2 ? 1 : Infinity;
  const cap = Math.max(DESKTOP_MIN_IDLE_ENGINES, Math.min(DESKTOP_MAX_IDLE_ENGINES, Math.floor(box.bytes / (4 * GB))));
  return availableBytes < box.bytes / 4 ? Math.min(DESKTOP_MIN_IDLE_ENGINES, cap) : cap;
}

export interface WarmEngine {
  idle: () => boolean;
  close: () => void;
}

const warmEngines = new Map<string, WarmEngine>();

export function keepWarm(key: string, engine: WarmEngine, box: Pick<BoxMemory, "bytes"> = boxMemory(),
  available: () => number = availableMemory, env: Record<string, string | undefined> = process.env): void {
  warmEngines.delete(key);
  warmEngines.set(key, engine);
  for (const [other, warm] of warmEngines) if (other !== key && !warm.idle()) warmEngines.delete(other);
  const extra = warmEngines.size - idleEnginesAllowed(box, available(), env);
  if (extra <= 0) return;
  for (const [other, warm] of [...warmEngines].slice(0, extra)) {
    warmEngines.delete(other);
    warm.close();
  }
}

export function armIdleClose(key: string, ms: number, engine: WarmEngine): ReturnType<typeof setTimeout> {
  const timer = setTimeout(engine.close, ms);
  timer.unref?.();
  keepWarm(key, engine);
  return timer;
}

export function stopIdleClose(key: string, timer: ReturnType<typeof setTimeout> | null): void {
  if (timer) clearTimeout(timer);
  warmEngines.delete(key);
}

export function warmEngineKeys(): string[] {
  return [...warmEngines.keys()];
}
