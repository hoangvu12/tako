import type { TakoBodyId } from "../../../../../packages/shared/tako-looks.ts";
import type { Point, TakoKey } from "./key.ts";
import { REST } from "./rest.ts";

export const INK = { line: "#2a1116", gold: "#f3cf8f", blush: "#f6a9bd", mouth: "#7c2b3f", tear: "#9bd8ff" } as const;

/** The outline's width; the half outside the body shows. */
export const STROKE = 7.711801242236025;
export const EYE_WIDTH = 4.47;
export const BLUSH = { rx: 2.65, ry: 4.1 } as const;
export const RING_LINE = 5.61;
export const RING_GOLD = 3.61;

/** Each body's width and height against the regular body's. */
export const BODY_SCALES: Record<TakoBodyId, readonly [width: number, height: number]> = {
  regular: [1, 1],
  tall: [0.8737, 1.3029],
  squat: [1.1958, 0.8485],
  ball: [1.0189, 0.9407],
  tiny: [0.6842, 0.6312],
  big: [1.2084, 1.2338],
};

/** How much finer a narrow body draws its face lines, 1 for the regular body. */
export const faceLineScale = (body: TakoBodyId) => Math.min(1, BODY_SCALES[body][0] + 0.12);

const xs = REST.outline.map((p) => p[0]);
/** The middle of the standing drawing's floor: bodies stretch about it. */
export const FLOOR: Point = [(Math.min(...xs) + Math.max(...xs)) / 2, Math.max(...REST.outline.map((p) => p[1]))];

let lastOnBody: { key: TakoKey; body: TakoBodyId; on: TakoKey } | null = null;

/**
 * A key on another body: stretched by the body's width and height scale along the key's own up (so a tipped or lying tall body stays
 * tall along itself), about the middle of the standing drawing's floor, then moved so its lowest point lands where a stretch along the
 * screen's up puts it. For an upright key this is the plain screen stretch.
 */
export function onBody(key: TakoKey, body: TakoBodyId): TakoKey {
  const [sx, sy] = BODY_SCALES[body];
  if (sx === 1 && sy === 1) return key;
  if (lastOnBody?.key === key && lastOnBody.body === body) return lastOnBody.on;
  const ul = Math.hypot(...key.up) || 1, u = [key.up[0] / ul, key.up[1] / ul] as const, v = [-u[1], u[0]] as const;
  const L = [sx * v[0] * v[0] + sy * u[0] * u[0], sx * v[0] * v[1] + sy * u[0] * u[1], sx * v[1] * v[0] + sy * u[1] * u[0], sx * v[1] * v[1] + sy * u[1] * u[1]] as const;
  const s = (p: Point): Point => { const x = p[0] - FLOOR[0], y = p[1] - FLOOR[1]; return [FLOOR[0] + L[0] * x + L[1] * y, FLOOR[1] + L[2] * x + L[3] * y]; };
  const low = Math.max(...key.outline.map((p) => p[1])), dy = FLOOR[1] + sy * (low - FLOOR[1]) - Math.max(...key.outline.map((p) => s(p)[1]));
  const m = (p: Point): Point => { const q = s(p); return [q[0], q[1] + dy]; };
  const F = key.face, M = key.ring.M, shine = m([key.shine[0], key.shine[1]]);
  const on: TakoKey = {
    ...key, outline: key.outline.map(m), head: m(key.head), inner: key.inner.map(m),
    up: [L[3] * key.up[0] - L[1] * key.up[1], -L[2] * key.up[0] + L[0] * key.up[1]], shine: [shine[0], shine[1], key.shine[2] * sx, key.shine[3] * sy],
    face: { ...F, eyes: F.eyes.map(([a, b]): [Point, Point] => [m(a), m(b)]), mouth: m(F.mouth), blush: F.blush.map(m), mouthWidth: F.mouthWidth * sx },
    ring: { c: m(key.ring.c), M: [L[0] * M[0] + L[1] * M[2], L[0] * M[1] + L[1] * M[3], L[2] * M[0] + L[3] * M[2], L[2] * M[1] + L[3] * M[3]] },
    hands: key.hands.map((h) => ({ root: m(h.root), tip: m(h.tip), r: h.r * sx })),
    lines: key.lines.map((l) => ({ ...l, points: l.points.map(m) })),
  };
  lastOnBody = { key, body, on };
  return on;
}

/**
 * `ink` mixed toward `to` by t. A hex ink is mixed here, as the drawing's own colours are; any other CSS colour (a theme variable)
 * is left to the browser.
 */
export function mixInk(ink: string, to: string, t: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(ink)) return `color-mix(in srgb, ${ink} ${Math.round((1 - t) * 100)}%, ${to})`;
  const p = (h: string) => [0, 2, 4].map((i) => parseInt(h.slice(1 + i, 3 + i), 16)), a = p(ink), b = p(to);
  return `#${a.map((v, i) => Math.round(v + (b[i]! - v) * t).toString(16).padStart(2, "0")).join("")}`;
}
