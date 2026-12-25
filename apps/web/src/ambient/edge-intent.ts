export const REVEAL = Object.freeze({
  dwellMs: 200,
  settlePx: 10,
  quietMs: 700,
});

export interface EdgePoint { x: number; y: number; inZone: boolean; buttons?: number; at?: number }

export interface EdgeIntent {
  point(next: EdgePoint): void;
  press(): void;
  reset(): void;
  quiet(at?: number): void;
  dispose(): void;
}

export function createEdgeIntent(open: () => void, now: () => number = Date.now): EdgeIntent {
  let arrived = false;
  let inZone = false;
  let quietUntil = -Infinity;
  let anchor: { x: number; y: number } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => { clearTimeout(timer); timer = undefined; anchor = null; };
  const fire = () => { timer = undefined; anchor = null; arrived = false; open(); };
  return {
    point({ x, y, inZone: zone, buttons = 0, at = now() }) {
      if (!zone) {
        inZone = false;
        arrived = false;
        stop();
        return;
      }
      if (!inZone) {
        inZone = true;
        arrived = true;
      }
      if (!arrived || buttons !== 0 || at < quietUntil) { stop(); return; }
      if (anchor && Math.hypot(x - anchor.x, y - anchor.y) <= REVEAL.settlePx) return;
      clearTimeout(timer);
      anchor = { x, y };
      timer = setTimeout(fire, REVEAL.dwellMs);
    },
    press() {
      if (!inZone) return;
      stop();
      arrived = false;
      open();
    },
    reset() {
      inZone = false;
      arrived = false;
      stop();
    },
    quiet(at = now()) {
      quietUntil = at + REVEAL.quietMs;
      stop();
    },
    dispose: stop,
  };
}
