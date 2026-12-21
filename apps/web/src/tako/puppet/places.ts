import type { Point, TakoKey } from "./key.ts";
import { REST } from "./rest.ts";

const n = (v: number) => (Math.round(v * 100) / 100).toString();
const MOUTH_WIDTH_IN_FACE_UNITS = 13.096;

interface Box { O: Point; v: Point; d: Point; w: number; h: number }

function bodyBox(key: TakoKey): Box {
  const l = Math.hypot(...key.up) || 1, u: Point = [key.up[0] / l, key.up[1] / l], v: Point = [-u[1], u[0]], d: Point = [-u[0], -u[1]];
  const trunk = key.outline.filter((_, i) => i <= 56 || (i >= 84 && i <= 132) || i >= 164);
  const along = (axis: Point) => trunk.map((p) => p[0] * axis[0] + p[1] * axis[1]), a = along(v), b = along(d);
  const [a0, a1, b0, b1] = [Math.min(...a), Math.max(...a), Math.min(...b), Math.max(...b)], ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  return { O: [v[0] * ca + d[0] * cb, v[1] * ca + d[1] * cb], v, d, w: (a1 - a0) / 2, h: (b1 - b0) / 2 };
}

const eyeMiddle = (e: [Point, Point]): Point => [(e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2];

function faceFrame(key: TakoKey) {
  const [L, R] = key.face.eyes.map(eyeMiddle) as [Point, Point];
  return { C: [(L[0] + R[0]) / 2, (L[1] + R[1]) / 2] as Point, rad: Math.atan2(R[1] - L[1], R[0] - L[0]), m: key.face.mouthWidth / MOUTH_WIDTH_IN_FACE_UNITS, half: Math.hypot(R[0] - L[0], R[1] - L[1]) / 2 };
}

const REST_BOX = bodyBox(REST), REST_FACE = faceFrame(REST);

/** SVG transforms that carry a part drawn in face units (the standing drawing's face: origin between the eyes, x along them, the mouth 13 wide) onto a key. */
export interface Placements {
  /** On the face: follows the key's face marks. */
  face: string;
  /** On the body: follows the key's body box, so it stays on the body when the face turns away. */
  body: string;
  /**
   * Held in front: on the body, travelling across the body box as far as the face has (to the edge when the tako turns side on or tips
   * back) and narrowing as it goes; as the face goes out of sight it reaches the edge and comes back to the middle behind the body.
   */
  held: string;
  /** As `held`, for a thing held out past the body's sides: behind the body it keeps its size, so it still shows past the outline. */
  heldPastTheSides: string;
  /** Draw held parts behind the body (the face is mostly out of sight). */
  heldBehind: boolean;
  /** Half the distance between the eyes' middles, in face units. */
  eyeHalfSpan: number;
  /** Face units per frame pixel. */
  faceUnitsPerPixel: number;
  /** A point of the key in face units. */
  toFace: (p: Point) => Point;
}

export function placements(key: TakoKey): Placements {
  const F = faceFrame(key), M = Math.max(0.2, F.m);
  const face = `translate(${n(F.C[0])} ${n(F.C[1])}) rotate(${n((F.rad * 180) / Math.PI)}) scale(${M.toFixed(3)})`;
  const box = bodyBox(key), { C: c, rad, m } = REST_FACE;
  const map = ([x, y]: Point): Point => {
    const p = [c[0] + m * (x * Math.cos(rad) - y * Math.sin(rad)), c[1] + m * (x * Math.sin(rad) + y * Math.cos(rad))], q = [p[0]! - REST_BOX.O[0], p[1]! - REST_BOX.O[1]] as const;
    const a = ((q[0] * REST_BOX.v[0] + q[1] * REST_BOX.v[1]) / REST_BOX.w) * box.w, b = ((q[0] * REST_BOX.d[0] + q[1] * REST_BOX.d[1]) / REST_BOX.h) * box.h;
    return [box.O[0] + box.v[0] * a + box.d[0] * b, box.O[1] + box.v[1] * a + box.d[1] * b];
  };
  const o = map([0, 0]), x = map([1, 0]), y = map([0, 1]);
  const body = `matrix(${[x[0] - o[0], x[1] - o[1], y[0] - o[0], y[1] - o[1], o[0], o[1]].map((v) => v.toFixed(4)).join(" ")})`;
  const shown = Math.max(0, Math.min(1, key.faceOn)), { v, d, O, w, h } = box;
  const within = (p: Point, b: Box): Point => [((p[0] - b.O[0]) * b.v[0] + (p[1] - b.O[1]) * b.v[1]) / b.w, ((p[0] - b.O[0]) * b.d[0] + (p[1] - b.O[1]) * b.d[1]) / b.h];
  const here = within(F.C, box), home = within(REST_FACE.C, REST_BOX), moved = [0, 1].map((i) => Math.max(-1, Math.min(1, here[i]! - home[i]!))) as Point;
  const far = Math.max(Math.abs(moved[0]), Math.abs(moved[1])), edge = far < 0.05 ? [0, 0] : moved.map((q) => q / far), gone = 1 - shown;
  const go = gone <= 0.5 ? moved.map((q, i) => q + (edge[i]! - q) * (gone / 0.5)) : edge.map((q) => q * (1 - (gone - 0.5) / 0.5));
  const heldAt = (tuck: number) => {
    const sx = (1 - 0.55 * Math.abs(go[0]!)) * tuck, sy = (1 - 0.55 * Math.abs(go[1]!)) * tuck;
    const squeeze = [v[0] * v[0] * sx + d[0] * d[0] * sy, v[1] * v[0] * sx + d[1] * d[0] * sy, v[0] * v[1] * sx + d[0] * d[1] * sy, v[1] * v[1] * sx + d[1] * d[1] * sy];
    return `translate(${n(v[0] * go[0]! * w + d[0] * go[1]! * h)} ${n(v[1] * go[0]! * w + d[1] * go[1]! * h)}) translate(${n(O[0])} ${n(O[1])}) matrix(${squeeze.map((q) => q.toFixed(4)).join(" ")} 0 0) translate(${n(-O[0])} ${n(-O[1])}) ${body}`;
  };
  const cos = Math.cos(F.rad), sin = Math.sin(F.rad);
  const toFace = (p: Point): Point => { const dx = p[0] - F.C[0], dy = p[1] - F.C[1]; return [(dx * cos + dy * sin) / M, (-dx * sin + dy * cos) / M]; };
  return { face, body, held: heldAt(1 - 0.45 * gone), heldPastTheSides: heldAt(1), heldBehind: shown < 0.5, eyeHalfSpan: F.half / M, faceUnitsPerPixel: 1 / M, toFace };
}
