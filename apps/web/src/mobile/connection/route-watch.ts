import type { PhoneTransport } from "../transport/transport";

export const ROUTE_STUCK_MS = 45_000;
export const ROUTE_CHECK_MS = 15_000;

export interface RouteWatch {
  heardAt: () => number | null;
  online: () => boolean;
  visible: () => boolean;
  rewalk: () => Promise<void>;
  onNetworkChange?: (listener: () => void) => () => void;
  now?: () => number;
  every?: (run: () => void, ms: number) => () => void;
}

export function watchRoute(watch: RouteWatch): () => void {
  const now = watch.now ?? Date.now;
  const every = watch.every ?? ((run, ms) => { const timer = setInterval(run, ms); return () => clearInterval(timer); });
  const startedAt = now();
  let lastWalk = -Infinity;
  let walking = false;
  let stopped = false;
  const check = (moved = false) => {
    if (stopped || walking || !watch.online() || !watch.visible()) return;
    const at = now();
    if (!moved && (at - Math.max(watch.heardAt() ?? startedAt, startedAt) < ROUTE_STUCK_MS || at - lastWalk < ROUTE_STUCK_MS)) return;
    lastWalk = at;
    walking = true;
    void watch.rewalk().catch(() => {}).finally(() => { walking = false; });
  };
  const stop = every(() => check(), ROUTE_CHECK_MS);
  const unlisten = watch.onNetworkChange?.(() => check(true));
  return () => { stopped = true; stop(); unlisten?.(); };
}

export function sameRoute(a: PhoneTransport, b: PhoneTransport): boolean {
  return a.origin === b.origin;
}
