import { hemShown } from "./hem.ts";
import type { Hand, InnerLine, Point, TakoKey } from "./key.ts";

export type Shape = number | readonly Shape[] | { readonly [field: string]: Shape };

export const flat = (v: Shape): number[] => (Array.isArray(v) ? v.flatMap(flat) : typeof v === "number" ? [v] : Object.values(v).flatMap(flat));
export const rebuild = (x: Shape, next: () => number): Shape =>
  Array.isArray(x) ? x.map((y) => rebuild(y, next)) : typeof x === "number" ? next() : Object.fromEntries(Object.entries(x).map(([k, y]) => [k, rebuild(y, next)]));

export interface Stop {
  t: number;
  key: TakoKey;
  /** The key is held here: the blend arrives and leaves with no speed. */
  hold?: boolean;
}

/** A cubic Hermite through keys at given times, its tangents from the neighbouring keys and zero at holds and both ends. */
export function timeline(stops: readonly Stop[]): (t: number) => TakoKey {
  const fields = Object.keys(stops[0]!.key);
  const vecs = stops.map((s) => fields.flatMap((field) => flat((s.key as unknown as Record<string, Shape>)[field]!)));
  const tans = stops.map((_, i) => {
    if (i === 0 || i === stops.length - 1 || stops[i]!.hold) return vecs[i]!.map(() => 0);
    const dt = stops[i + 1]!.t - stops[i - 1]!.t;
    return vecs[i]!.map((_, j) => (vecs[i + 1]![j]! - vecs[i - 1]![j]!) / dt);
  });
  return (t) => {
    if (t <= stops[0]!.t) return stops[0]!.key;
    if (t >= stops.at(-1)!.t) return stops.at(-1)!.key;
    let i = 0;
    while (stops[i + 1]!.t < t) i += 1;
    const h = stops[i + 1]!.t - stops[i]!.t, s = (t - stops[i]!.t) / h;
    const h00 = 2 * s ** 3 - 3 * s ** 2 + 1, h10 = s ** 3 - 2 * s ** 2 + s, h01 = -2 * s ** 3 + 3 * s ** 2, h11 = s ** 3 - s ** 2;
    const v = vecs[i]!.map((p0, j) => h00 * p0 + h10 * h * tans[i]![j]! + h01 * vecs[i + 1]![j]! + h11 * h * tans[i + 1]![j]!);
    let n = 0;
    const from = stops[i]!.key as unknown as Record<string, Shape>;
    return Object.fromEntries(fields.map((field) => [field, rebuild(from[field]!, () => v[n++]!)])) as unknown as TakoKey;
  };
}

/** The hem wave's phase (leg spacings) on each new pose of a move whose keys set none, in turn, so the hem rocks with every new drawing. */
export const HEM_STEPS = [0, -0.45, 0, 0.45] as const;
const HEM_FADE_SECONDS = 0.15;
export const REST_NAME = "rest";

export interface MoveStop {
  t: number;
  key: string;
  hold?: boolean;
}

/**
 * A move's keys on its timeline, with the hem rules every move shares: each new key takes the next of HEM_STEPS as its hem phase (0 on
 * the standing drawing; a key that sets its own phase keeps it), so the hem holds while a key holds; and the hem wave never appears or
 * hides faster than once per HEM_FADE_SECONDS between stops. Across a loop the steps are spread over whole rounds of HEM_STEPS, so the
 * hem leaves the loop's start as it reaches its end.
 */
export function moveTimeline(keys: Readonly<Record<string, TakoKey>>, stops: readonly MoveStop[], loop?: readonly [from: number, to: number]): (t: number) => TakoKey {
  let step = 0;
  const steps = stops.map((s, i) => (i > 0 && s.key !== stops[i - 1]!.key ? (step += 1) : step));
  const from = loop ? steps[stops.findIndex((s) => s.t >= loop[0] - 1e-6)]! : 0, across = loop ? steps[stops.findIndex((s) => s.t >= loop[1] - 1e-6)]! - from : 0;
  const rounds = HEM_STEPS.length * Math.max(1, Math.floor(across / HEM_STEPS.length));
  const turn = (n: number) => (n <= from || !across ? n : n <= from + across ? from + Math.round(((n - from) * rounds) / across) : n - across + rounds);
  const phases = stops.map((s, i) => (s.key === REST_NAME ? 0 : HEM_STEPS[turn(steps[i]!) % HEM_STEPS.length]!));
  const show = stops.map((s) => hemShown(keys[s.key]!));
  for (let i = 1; i < stops.length; i += 1) show[i] = Math.min(show[i]!, show[i - 1]! + (stops[i]!.t - stops[i - 1]!.t) / HEM_FADE_SECONDS);
  for (let i = stops.length - 2; i >= 0; i -= 1) show[i] = Math.min(show[i]!, show[i + 1]! + (stops[i + 1]!.t - stops[i]!.t) / HEM_FADE_SECONDS);
  return timeline(stops.map((s, i) => {
    const key = keys[s.key]!;
    return { t: s.t, hold: s.hold, key: { ...key, hemPhase: key.hemPhase ?? phases[i], hemShow: show[i] } };
  }));
}

const nearestPoint = (pts: readonly Point[], q: Point): Point => pts.reduce((b, p) => (Math.hypot(p[0] - q[0], p[1] - q[1]) < Math.hypot(b[0] - q[0], b[1] - q[1]) ? p : b)).slice() as Point;
const tucked = (key: TakoKey, h: Hand): Hand => { const p = nearestPoint(key.outline, h.tip); return { root: p, tip: [p[0], p[1]], r: 0 }; };
const shrunk = (key: TakoKey, l: InnerLine): InnerLine => { const p = nearestPoint(key.outline, l.points[0]!); return { points: l.points.map(() => [p[0], p[1]]), on: 1 }; };
const sameLines = (a: readonly InnerLine[], b: readonly InnerLine[]) => a.length === b.length && a.every((l, i) => l.points.length === b[i]!.points.length);

function matched(key: TakoKey, other: TakoKey, first: boolean): TakoKey {
  const F = key.face;
  const hands = key.hands.length === other.hands.length ? key.hands
    : first ? [...key.hands, ...other.hands.map((h) => tucked(key, h))] : [...other.hands.map((h) => tucked(key, h)), ...key.hands];
  const lines = sameLines(key.lines, other.lines) ? key.lines
    : first ? [...key.lines, ...other.lines.map((l) => shrunk(key, l))] : [...other.lines.map((l) => shrunk(key, l)), ...key.lines];
  return {
    outline: key.outline, head: key.head, up: key.up, face: { eyes: F.eyes, mouth: F.mouth, mouthWidth: F.mouthWidth, blush: F.blush }, faceOn: key.faceOn,
    ring: { c: key.ring.c, M: key.ring.M }, ringFront: key.ringFront, shine: key.shine, shineOn: key.shineOn, inner: key.inner, hands, lines,
    hemPhase: key.hemPhase ?? 0, hemShow: key.hemShow ?? hemShown(key),
  };
}

/**
 * The key s of the way from a to b (0 is a, 1 is b), point by point. Hands or inner lines one key has and the other lacks grow out of
 * (or shrink into) the outline.
 */
export function blendKeys(a: TakoKey, b: TakoKey, s: number): TakoKey {
  const from = matched(a, b, true), to = matched(b, a, false), x = flat(from as unknown as Shape), y = flat(to as unknown as Shape);
  let i = 0;
  return rebuild(from as unknown as Shape, () => { const v = x[i]! + (y[i]! - x[i]!) * s; i += 1; return v; }) as unknown as TakoKey;
}
