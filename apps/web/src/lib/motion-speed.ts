type Bezier = readonly [number, number, number, number];
type Spring = { stiffness: number; damping: number; mass?: number };

export const MOTION: { scale: number; damping: number; easeOut: Bezier; easeInOut: Bezier } = {
  scale: 1.4, damping: 1.08, easeOut: [0.25, 0.85, 0.3, 1], easeInOut: [0.45, 0.05, 0.25, 1],
};

export function pacedMs(ms: number): number {
  return Math.round(ms * MOTION.scale);
}

export function pacedSeconds(seconds: number): number {
  return Math.round(seconds * MOTION.scale * 1000) / 1000;
}

export function pacedSpring<T extends Spring>(spring: T): T {
  const mass = spring.mass ?? 1;
  const stiffness = spring.stiffness / (MOTION.scale * MOTION.scale);
  const critical = 2 * Math.sqrt(stiffness * mass);
  return { ...spring, stiffness: Math.round(stiffness * 100) / 100, damping: Math.round(Math.max(critical, (spring.damping / MOTION.scale) * MOTION.damping) * 100) / 100 };
}

export const cssBezier = (curve: Bezier): string => `cubic-bezier(${curve.join(", ")})`;

export function setMotionVars(root: HTMLElement): void {
  root.style.setProperty("--motion-scale", String(MOTION.scale));
  root.style.setProperty("--motion-ease-out", cssBezier(MOTION.easeOut));
  root.style.setProperty("--motion-ease-in-out", cssBezier(MOTION.easeInOut));
}

export interface SpringTiming { duration: number; easing: string }

const springs = new Map<string, { at: (seconds: number) => number; end: number; bezier?: Bezier }>();
let linearEasing: boolean | undefined;

/** Safari before 17.2 and an Android WebView before 113 cannot parse linear(), and animate() throws on it. */
export function springTiming(stiffness: number, damping: number, velocity = 0): SpringTiming {
  const { at, end } = springCurve(stiffness, damping, velocity);
  const steps = 48;
  const points = Array.from({ length: steps + 1 }, (_, i) => i === steps ? "1" : String(Math.round(at((end * i) / steps) * 10000) / 10000));
  const linear = `linear(${points.join(", ")})`;
  if (!springs.has(linear)) springs.set(linear, { at, end });
  return { duration: Math.round(end * 1000), easing: supportsLinearEasing() ? linear : cssBezier(springBezier(linear)) };
}

export function supportsLinearEasing(): boolean {
  if (linearEasing === undefined) {
    const supports = typeof CSS === "undefined" ? undefined : CSS.supports?.bind(CSS);
    linearEasing = !supports || !supports("transition-timing-function", "ease") || supports("transition-timing-function", "linear(0, 1)");
  }
  return linearEasing;
}

export function setLinearEasingSupport(supported: boolean | undefined): void {
  linearEasing = supported;
}

export function bezierOf(easing: string): number[] | null {
  const written = /cubic-bezier\(([^)]+)\)/.exec(easing)?.[1]?.split(",").map(Number);
  if (written?.length === 4 && written.every(Number.isFinite)) return written;
  return springs.has(easing) ? [...springBezier(easing)] : null;
}

function springBezier(linear: string): Bezier {
  const spring = springs.get(linear)!;
  spring.bezier ??= fitBezier((x) => spring.at(x * spring.end));
  return spring.bezier;
}

export function fitBezier(curve: (x: number) => number): Bezier {
  const xs = Array.from({ length: 17 }, (_, i) => i / 16);
  const want = xs.map(curve);
  const cost = (b: number[]) => xs.reduce((sum, x, i) => sum + (bezierAt(b, x) - want[i]!) ** 2, 0);
  let best = [0.25, 1, 0.5, 1], score = cost(best);
  for (let step = 0.2; step > 0.004; step /= 2) {
    for (let moved = true; moved;) {
      moved = false;
      for (let k = 0; k < 4; k++) for (const sign of [-1, 1]) {
        const next = [...best];
        next[k] = Math.round((next[k]! + sign * step) * 1000) / 1000;
        if ((k === 0 || k === 2) && (next[k]! < 0 || next[k]! > 1)) continue;
        if (next[k]! < -0.5 || next[k]! > 2) continue;
        const c = cost(next);
        if (c < score - 1e-9) { best = next; score = c; moved = true; }
      }
    }
  }
  return best as unknown as Bezier;
}

export function bezierAt(b: readonly number[], x: number): number {
  const along = (p1: number, p2: number, t: number) => 3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t;
  let lo = 0, hi = 1, t = x;
  for (let i = 0; i < 24; i++) {
    t = (lo + hi) / 2;
    if (along(b[0]!, b[2]!, t) < x) lo = t; else hi = t;
  }
  return along(b[1]!, b[3]!, t);
}

export function springCurve(stiffness: number, damping: number, velocity = 0): { at: (seconds: number) => number; end: number } {
  const w = Math.sqrt(stiffness);
  const z = Math.min(1, damping / (2 * w));
  const wd = w * Math.sqrt(1 - z * z);
  const at = (t: number) => z >= 1 ? 1 - (1 + (w - velocity) * t) * Math.exp(-w * t)
    : 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w - velocity) / wd) * Math.sin(wd * t));
  const lift = 1 + Math.abs(velocity) / w;
  const envelope = (t: number) => lift * (z >= 1 ? (1 + w * t) * Math.exp(-w * t) : Math.exp(-z * w * t) / Math.sqrt(1 - z * z));
  let end = 0.05;
  while (envelope(end) > 0.001 && end < 2) end += 0.005;
  return { at, end };
}

const rides = new WeakMap<Element, Animation>();

export function rideFrom(el: Element, axis: "x" | "y", startPx: number, timing: SpringTiming): Animation | null {
  const riding = rides.get(el);
  const stillPx = riding?.playState === "running" ? parseFloat(getComputedStyle(el).translate.split(" ")[axis === "x" ? 0 : 1] ?? "0") : 0;
  if (Math.abs(startPx) < 0.5) return null;
  riding?.cancel();
  const from = `${startPx + stillPx}px`;
  const ride = el.animate([{ translate: axis === "x" ? from : `0 ${from}` }, { translate: "0 0" }], timing);
  ride.startTime = document.timeline.currentTime;
  rides.set(el, ride);
  return ride;
}
