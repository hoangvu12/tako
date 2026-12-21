import type { TakoBodyId } from "../../../../../packages/shared/tako-looks.ts";
import type { Hand, InnerLine, TakoKey } from "../puppet/key.ts";
import { REST_NAME, moveTimeline, type MoveStop } from "../puppet/move.ts";
import { REST } from "../puppet/rest.ts";
import { sparklePainter, type SparkleSets } from "./sparkles.ts";

export const MOVE_NAMES = ["jump-flip", "head-bob", "hop", "fast-bounce", "sway", "jelly", "looks-behind", "flops-over"] as const;
export type MoveName = (typeof MOVE_NAMES)[number];

/** One of the eight moves, ready to play: it starts and ends on the standing drawing, held. */
export interface Move {
  name: MoveName;
  seconds: number;
  keyAt(t: number): TakoKey;
  /** A span that repeats with no seam; a move without one repeats whole. */
  loop?: readonly [from: number, to: number];
  /** A span where the tako lies still, skipped when the move is asked to end early. */
  still?: readonly [from: number, to: number];
  /** What the move draws around the tako at time t, in the key's frame pixels. */
  around?(t: number, body: TakoBodyId): string;
}

/**
 * A move as stored: its keys, each a list of whole steps away from the standing drawing (STEPS: a twentieth of a pixel, finer for
 * directions and opacities), every number taken twice as the difference from the number two before it (an outline's x and y follow
 * their neighbours, so the differences stay small).
 */
export interface MoveData {
  stops: [t: number, key: string, hold?: 1][];
  loop?: [number, number];
  still?: [number, number];
  rest: { hands: Hand[]; lines: InnerLine[]; hemPhase?: number };
  keys: Record<string, number[]>;
  sparkles?: SparkleSets;
}

const PIXEL_STEP = 0.05;
const STEPS: Readonly<Record<string, number>> = { up: 0.0005, faceOn: 0.005, ringFront: 0.005, shineOn: 0.005, on: 0.005, hemPhase: 0.005 };

type Shape = number | readonly Shape[] | { readonly [field: string]: Shape };
const flat = (v: Shape): number[] => (Array.isArray(v) ? v.flatMap(flat) : typeof v === "number" ? [v] : Object.values(v).flatMap(flat));
const stepsOf = (v: Shape, step: number): number[] =>
  Array.isArray(v) ? v.flatMap((x) => stepsOf(x, step)) : typeof v === "number" ? [step] : Object.entries(v).flatMap(([k, x]) => stepsOf(x, STEPS[k] ?? PIXEL_STEP));
const rebuild = (x: Shape, next: () => number): Shape =>
  Array.isArray(x) ? x.map((y) => rebuild(y, next)) : typeof x === "number" ? next() : Object.fromEntries(Object.entries(x).map(([k, y]) => [k, rebuild(y, next)]));

export function decodeMove(name: MoveName, data: MoveData): Move {
  const rest: TakoKey = { ...REST, hands: data.rest.hands, lines: data.rest.lines, ...(data.rest.hemPhase === undefined ? {} : { hemPhase: data.rest.hemPhase }) };
  const step = stepsOf(rest as unknown as Shape, PIXEL_STEP), restSteps = flat(rest as unknown as Shape).map((v, i) => Math.round(v / step[i]!));
  const keys: Record<string, TakoKey> = { [REST_NAME]: rest };
  for (const [key, steps] of Object.entries(data.keys)) {
    const d = steps.slice();
    for (let pass = 0; pass < 2; pass += 1) for (let i = 2; i < d.length; i += 1) d[i]! += d[i - 2]!;
    let n = 0;
    keys[key] = rebuild(rest as unknown as Shape, () => { const v = (restSteps[n]! + d[n]!) * step[n]!; n += 1; return v; }) as unknown as TakoKey;
  }
  const stops: MoveStop[] = data.stops.map(([t, key, hold]) => ({ t, key, hold: hold === 1 }));
  return {
    name, seconds: stops.at(-1)!.t, keyAt: moveTimeline(keys, stops), loop: data.loop, still: data.still,
    around: data.sparkles && sparklePainter(stops, keys, data.sparkles),
  };
}

const STORED: Record<MoveName, () => Promise<{ default: unknown }>> = {
  "jump-flip": () => import("./jump-flip.json"),
  "head-bob": () => import("./head-bob.json"),
  hop: () => import("./hop.json"),
  "fast-bounce": () => import("./fast-bounce.json"),
  sway: () => import("./sway.json"),
  jelly: () => import("./jelly.json"),
  "looks-behind": () => import("./looks-behind.json"),
  "flops-over": () => import("./flops-over.json"),
};

const loaded = new Map<MoveName, Move>();
const loading = new Map<MoveName, Promise<Move>>();

export const loadedMove = (name: MoveName): Move | undefined => loaded.get(name);

/** Each move's keys load the first time a tako plays it; a load that fails is tried again the next time. */
export function loadMove(name: MoveName): Promise<Move> {
  let pending = loading.get(name);
  if (!pending) {
    pending = STORED[name]().then((stored) => {
      const move = decodeMove(name, stored.default as MoveData);
      loaded.set(name, move);
      return move;
    }, (error: unknown) => {
      loading.delete(name);
      throw error;
    });
    loading.set(name, pending);
  }
  return pending;
}
