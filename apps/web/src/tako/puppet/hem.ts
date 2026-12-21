import type { Point, TakoKey } from "./key.ts";
import { REST } from "./rest.ts";

interface Notch { i: number; l: number; r: number; depth: number }
interface Hem { notches: Notch[]; corners: { i: number }[] }

export const centroid = (pts: readonly Point[]): Point => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
const ramp = (x: number, from: number, to: number) => Math.max(0, Math.min(1, (x - from) / (to - from)));

function hemOf(key: TakoKey): Hem {
  const n = key.outline.length, ul = Math.hypot(...key.up) || 1, u = [key.up[0] / ul, key.up[1] / ul], at = (i: number) => (i + n) % n;
  const along = key.outline.map((p) => -(p[0] * u[0]! + p[1] * u[1]!)), hi = Math.max(...along), band = 0.2 * (hi - Math.min(...along));
  const lobe = (i: number, s: number) => { let k = at(i + s); for (let j = 2; j <= 14; j += 1) if (along[at(i + s * j)]! > along[k]!) k = at(i + s * j); return k; };
  const notches: Notch[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = along[i]!;
    if (a < hi - band || [-3, -2, -1, 1, 2, 3].some((j) => along[at(i + j)]! < a)) continue;
    const l = lobe(i, -1), r = lobe(i, 1), depth = Math.min(along[l]!, along[r]!) - a;
    if (depth < 1.5 || notches.some((o) => Math.min(Math.abs(o.i - i), n - Math.abs(o.i - i)) < 4)) continue;
    notches.push({ i, l, r, depth });
  }
  const pos = (i: number) => { const p = key.outline[i]!; return p[0] * -u[1]! + p[1] * u[0]!; };
  notches.sort((x, y) => pos(x.i) - pos(y.i));
  const corners = notches.length ? ([[notches[0]!, -1], [notches.at(-1)!, 1]] as const).map(([end, s]) => {
    const outward = pos(end.l) * s > pos(end.r) * s ? -1 : 1, bottom = outward < 0 ? end.l : end.r;
    let i = bottom;
    for (let j = 1; j < 30 && along[at(i + outward)]! > along[bottom]! - end.depth; j += 1) i = at(i + outward);
    return { i };
  }) : [];
  return { notches, corners };
}

const REST_HEM = hemOf(REST);

const WAVE = { spacing: 0.29, depth: 0.09, hang: 0.03, line: 2, corner: 0.35, legWidth: 0.32, leg: 0.7, tilt: [30, 55], open: [0, 0.5], wide: { tilt: [60, 85], open: [3, 30] } } as const;

/** The front row's visible line along the hem. */
export const HEM_LINE = WAVE.line;

function hemUp(key: TakoKey, hem: Hem): Point {
  const o = key.outline, [L, R] = hem.corners.map((c) => o[c.i]!) as [Point, Point], c = centroid(o), hl = Math.hypot(R[0] - L[0], R[1] - L[1]) || 1;
  const u: Point = [(R[1] - L[1]) / hl, -(R[0] - L[0]) / hl];
  return u[0] * (c[0] - L[0]) + u[1] * (c[1] - L[1]) < 0 ? [-u[0], -u[1]] : u;
}

const area = (pts: readonly Point[]) => Math.abs(pts.reduce((sum, p, i) => { const q = pts[(i + 1) % pts.length]!; return sum + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);

/**
 * How much of the hem wave a key shows, 0..1: none as the hem or the head tips from `tilt[0]` to `tilt[1]` degrees off upright, or as
 * the hem opening's area grows over `open` (in 60 px², the hem faces us).
 */
export function hemShown(key: TakoKey, tilt: readonly number[] = WAVE.tilt, open: readonly number[] = WAVE.open): number {
  const hem = REST_HEM;
  if (!hem.corners.length) return 0;
  const u = hemUp(key, hem), kl = Math.hypot(...key.up) || 1, cos = (d: number) => Math.cos((d * Math.PI) / 180);
  return (1 - ramp(area(key.inner) / 60, open[0]!, open[1]!)) * ramp(Math.min(-u[1], -key.up[1] / kl), cos(tilt[1]!), cos(tilt[0]!));
}

export interface HemWave {
  show: number;
  /** The key's outline with its hem replaced by the wave. */
  outline: Point[];
  /** The back legs' outline, drawn behind the body. */
  back: Point[];
  /** The outline indices along the hem. */
  hem: number[];
}

/**
 * The hem as one wave from corner to corner: its downward lobes are the front legs and, half a step on, the back legs fill the arches
 * between them down to the floor. Spacing and depth are parts of the standing drawing's hem width (a spread skirt is shallower and
 * shows more legs, entering at the corners); the phase is key.hemPhase; near each corner the wave rounds up into the side. As the
 * wave hides (key.hemShow, else hemShown) it eases back to the key's own hem and the back legs draw up behind it.
 * line: the outline stroke.
 */
export function hemWave(key: TakoKey, line: number): HemWave {
  const hem = REST_HEM, P = WAVE, o = key.outline, n = o.length;
  const none: HemWave = { show: 0, outline: o, back: [], hem: [] };
  if (!hem.corners.length) return none;
  const u = hemUp(key, hem), c = centroid(o);
  const v = [-u[1], u[0]] as const, along = (p: Point) => -(p[0] * u[0] + p[1] * u[1]), side = (p: Point) => p[0] * v[0] + p[1] * v[1];
  const at = (s: number, a: number): Point => [s * v[0] - a * u[0], s * v[1] - a * u[1]];
  const show = Math.min(1, key.hemShow ?? hemShown(key)) * hemShown(key, P.wide.tilt, P.wide.open);
  if (show <= 0) return none;
  const [from, to] = hem.corners.map((k) => k.i).sort((x, y) => x - y) as [number, number], path: number[] = [];
  for (let i = to; i !== from; i = (i + 1) % n) path.push(i);
  path.push(from);
  const old = path.map((i) => o[i]!), ss = old.map(side), as = old.map(along), m = old.length;
  const [ra, rb] = hem.corners.map((k) => REST.outline[k.i]!) as [Point, Point], restWidth = Math.hypot(rb[0] - ra[0], rb[1] - ra[1]);
  const S = P.spacing * restWidth, width = Math.abs(ss[m - 1]! - ss[0]!);
  const deep = hem.notches.reduce((sum, { i, l, r, depth }) => sum + ramp(Math.min(along(o[l]!), along(o[r]!)) - along(o[i]!), 0, depth), 0) / Math.max(1, hem.notches.length);
  const D = P.depth * restWidth * Math.min(1.5, restWidth / width) * deep;
  const bottoms = [...Array(m).keys()].filter((j) => j > 0 && j < m - 1 && [-3, -2, -1, 1, 2, 3].every((d) => as[j + d] === undefined || as[j + d]! <= as[j]!));
  const fit = bottoms.length ? bottoms : [...Array(m).keys()];
  const mean = (f: (j: number) => number) => fit.reduce((sum, j) => sum + f(j), 0) / fit.length, sm = mean((j) => ss[j]!), am = mean((j) => as[j]!);
  const slope = fit.length > 1 ? mean((j) => (ss[j]! - sm) * (as[j]! - am)) / Math.max(1e-6, mean((j) => (ss[j]! - sm) ** 2)) : 0;
  const floor = Math.max(...o.map(along)), raise = Math.max(...fit.map((j) => am + slope * (ss[j]! - sm))) + P.hang * S - floor;
  const base = (s: number) => am + slope * (s - sm) - raise, mid = (ss[0]! + ss[m - 1]!) / 2, phase = key.hemPhase ?? 0;
  const arch = (th: number) => (1 + Math.cos(2 * Math.PI * th)) / 2, K = P.hang * S + P.leg * D;
  const leg = (th: number) => { const x = (th - Math.round(th)) / P.legWidth; return Math.abs(x) < 1 ? K * Math.sqrt(1 - x * x) : -Infinity; };
  const lerp = (p: Point, q: Point, k: number): Point => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k], dir = Math.sign(ss[m - 1]! - ss[0]!) || 1;
  const front: Point[] = [], back: Point[] = [];
  for (let j = 0; j < m; j += 1) {
    const s = ss[0]! + ((ss[m - 1]! - ss[0]!) * j) / (m - 1), th = (s - mid) / S - phase, near = (s - ss[0]!) * dir < (ss[m - 1]! - s) * dir ? 0 : m - 1;
    const round = Math.sqrt(1 - (1 - Math.min(1, Math.abs(s - ss[near]!) / (P.corner * S))) ** 2), ac = as[near]!;
    const af = base(s) - D * arch(th), ab = Math.max(af, base(s) + line / 2 + P.hang * S - K + leg(th));
    const p = j === 0 || j === m - 1 ? old[j]! : lerp(old[j]!, at(s, ac + (af - ac) * round), show);
    front.push(p);
    back.push(lerp(p, at(s, ac + (ab - ac) * round), show));
  }
  const outline = o.slice();
  path.forEach((i, j) => { outline[i] = front[j]!; });
  const inside = front.slice().reverse().map((p): Point => { const d = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1, k = Math.min(1, (2 * line) / d); return [p[0] + (c[0] - p[0]) * k, p[1] + (c[1] - p[1]) * k]; });
  return { show, outline, back: [...back, ...inside], hem: path };
}

/** The hem opening's area in px². */
export const openingArea = (key: TakoKey) => area(key.inner);
