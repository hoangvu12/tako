import type { TakoBodyId } from "../../../../packages/shared/tako-looks.ts";
import { TAKO_VIEW, framePixelToView } from "./draw.ts";
import type { Move } from "./moves/index.ts";
import { centroid } from "./puppet/hem.ts";
import type { Point, TakoKey } from "./puppet/key.ts";
import { REST } from "./puppet/rest.ts";
import { STROKE, onBody } from "./puppet/style.ts";

/** How far past its box a tako may draw before something cuts it off, per side, in view units (the box is 84 across). */
export type Room = readonly [left: number, top: number, right: number, bottom: number];
/** How much of a move's travel away from standing is kept, across and up and down. */
export type Fit = readonly [shareKeptAcross: number, shareKeptUpDown: number];

export const ANY_ROOM: Room = [Infinity, Infinity, Infinity, Infinity];
export const FULL_TRAVEL: Fit = [1, 1];

const BOX = { low: [TAKO_VIEW.left, TAKO_VIEW.top], high: [TAKO_VIEW.left + TAKO_VIEW.size, TAKO_VIEW.top + TAKO_VIEW.size] } as const;
const EDGE = STROKE / 2 + 2;
const SAMPLES_PER_SECOND = 30;

interface Drawn { middle: Point; low: Point; high: Point }

function drawnOf(key: TakoKey, body: TakoBodyId): Drawn {
  const pts = onBody(key, body).outline.map(framePixelToView), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { middle: centroid(pts), low: [Math.min(...xs) - EDGE, Math.min(...ys) - EDGE], high: [Math.max(...xs) + EDGE, Math.max(...ys) + EDGE] };
}

const standing = new Map<TakoBodyId, Drawn>();
const standingOf = (body: TakoBodyId): Drawn => {
  let drawn = standing.get(body);
  if (!drawn) standing.set(body, (drawn = drawnOf(REST, body)));
  return drawn;
};

export function shareBelowMiddle(body: TakoBodyId, growth: number): number {
  const { low, high } = standingOf(body);
  return (((low[1] + high[1]) / 2) * growth - (BOX.low[1] + BOX.high[1]) / 2) / TAKO_VIEW.size;
}

/**
 * How far to move a key's drawing so it stays in the room: the share of its travel the fit drops, then whatever still sticks out pushed
 * back in. Nothing is asked of the standing drawing (a tall tako's ears may already pass the box), so standing never moves.
 */
export function shiftInRoom(key: TakoKey, body: TakoBodyId, fit: Fit, room: Room): Point {
  const home = standingOf(body), now = drawnOf(key, body), low = [BOX.low[0] - room[0], BOX.low[1] - room[1]], high = [BOX.high[0] + room[2], BOX.high[1] + room[3]];
  const along = (axis: 0 | 1) => {
    let shift = (fit[axis] - 1) * (now.middle[axis] - home.middle[axis]);
    const least = Math.min(low[axis]!, home.low[axis]), most = Math.max(high[axis]!, home.high[axis]);
    if (now.low[axis] + shift < least) shift = least - now.low[axis];
    else if (now.high[axis] + shift > most) shift = most - now.high[axis];
    return shift;
  };
  return [along(0), along(1)];
}

/**
 * The room between a mark's box and the nearest thing that clips it (a scrolling list, or the window), in view units of a tako drawn
 * `growth` times its size about the view's origin.
 */
export function roomAround(mark: Element, unitsPerPixel: number, growth: number): Room {
  const box = mark.getBoundingClientRect();
  let left = 0, top = 0, right = innerWidth, bottom = innerHeight;
  for (let up = mark.parentElement; up; up = up.parentElement) {
    const style = getComputedStyle(up);
    if (style.overflowX === "visible" && style.overflowY === "visible") continue;
    const clip = up.getBoundingClientRect();
    left = Math.max(left, clip.left);
    top = Math.max(top, clip.top);
    right = Math.min(right, clip.right);
    bottom = Math.min(bottom, clip.bottom);
  }
  const fromOrigin = [-BOX.low[0], -BOX.low[1], BOX.high[0], BOX.high[1]] as const;
  const units = (px: number, side: 0 | 1 | 2 | 3) => (fromOrigin[side] + Math.max(0, px * unitsPerPixel)) / growth - fromOrigin[side];
  return [units(box.left - left, 0), units(box.top - top, 1), units(right - box.right, 2), units(bottom - box.bottom, 3)];
}

interface ReachPastBox { side: 0 | 1 | 2 | 3; past: number; travelled: number }

const reaches = new Map<string, ReachPastBox[]>();

function reachOf(move: Move, body: TakoBodyId): ReachPastBox[] {
  const asked = `${move.name} ${body}`;
  let reach = reaches.get(asked);
  if (reach) return reach;
  const home = standingOf(body);
  reach = [];
  for (let i = 0; i <= move.seconds * SAMPLES_PER_SECOND; i += 1) {
    const now = drawnOf(move.keyAt(i / SAMPLES_PER_SECOND), body);
    for (const axis of [0, 1] as const) {
      const travelled = now.middle[axis] - home.middle[axis];
      if (Math.abs(travelled) <= 1e-6) continue;
      const past = travelled < 0 ? BOX.low[axis] - now.low[axis] : now.high[axis] - BOX.high[axis];
      reach.push({ side: travelled < 0 ? axis : axis === 0 ? 2 : 3, past, travelled: Math.abs(travelled) });
    }
  }
  reaches.set(asked, reach);
  return reach;
}

export function fitFor(move: Move, body: TakoBodyId, room: Room): Fit {
  const kept = [1, 1];
  for (const { side, past, travelled } of reachOf(move, body)) {
    const over = past - room[side], axis = side % 2;
    if (over > 0) kept[axis] = Math.min(kept[axis]!, Math.max(0, 1 - over / travelled));
  }
  return [kept[0]!, kept[1]!];
}
