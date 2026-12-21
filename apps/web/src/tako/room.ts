import type { TakoBodyId } from "../../../../packages/shared/tako-looks.ts";
import type { Move } from "./moves/index.ts";
import { centroid } from "./puppet/hem.ts";
import type { Point, TakoKey } from "./puppet/key.ts";
import { REST } from "./puppet/rest.ts";
import { FLOOR, STROKE, onBody } from "./puppet/style.ts";

/** How far past its box a tako may draw before something cuts it off, per side, in view units (the box is 84 across). */
export type Room = readonly [left: number, top: number, right: number, bottom: number];
/** How much of a move's travel away from standing is kept, across and up and down. */
export type Fit = readonly [across: number, upDown: number];

export const ANY_ROOM: Room = [Infinity, Infinity, Infinity, Infinity];
export const FULL_TRAVEL: Fit = [1, 1];

const VIEW_PER_PIXEL = 0.75;
const BOX = { left: -42, top: -82, right: 42, bottom: 2 };
const EDGE = STROKE / 2 + 2;
const SAMPLES_PER_SECOND = 30;

const toView = (p: Point): Point => [VIEW_PER_PIXEL * (p[0] - FLOOR[0]), VIEW_PER_PIXEL * (p[1] - FLOOR[1]) - 1.5];

interface Drawn { middle: Point; low: Point; high: Point }

/** Where a key's drawing on a body sits, in view units: its middle, and its box with the outline's stroke. */
function drawnOf(key: TakoKey, body: TakoBodyId): Drawn {
  const pts = onBody(key, body).outline.map(toView), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { middle: centroid(pts), low: [Math.min(...xs) - EDGE, Math.min(...ys) - EDGE], high: [Math.max(...xs) + EDGE, Math.max(...ys) + EDGE] };
}

const standing = new Map<TakoBodyId, Drawn>();
const standingOf = (body: TakoBodyId): Drawn => {
  let drawn = standing.get(body);
  if (!drawn) standing.set(body, (drawn = drawnOf(REST, body)));
  return drawn;
};

/**
 * How far to move a key's drawing so it stays in the room: the share of its travel the fit drops, then whatever still sticks out pushed
 * back in. Nothing is asked of the standing drawing (a tall tako's ears may already pass the box), so standing never moves.
 */
export function shiftInRoom(key: TakoKey, body: TakoBodyId, fit: Fit, room: Room): Point {
  const home = standingOf(body), now = drawnOf(key, body), low = [BOX.left - room[0], BOX.top - room[1]], high = [BOX.right + room[2], BOX.bottom + room[3]];
  return [0, 1].map((axis) => {
    let shift = (fit[axis]! - 1) * (now.middle[axis]! - home.middle[axis]!);
    const least = Math.min(low[axis]!, home.low[axis]!), most = Math.max(high[axis]!, home.high[axis]!);
    if (now.low[axis]! + shift < least) shift = least - now.low[axis]!;
    else if (now.high[axis]! + shift > most) shift = most - now.high[axis]!;
    return shift;
  }) as Point;
}

/** The room between a mark's box and the nearest thing that clips it (a scrolling list, or the window), in view units. */
export function roomAround(mark: Element, unitsPerPixel: number): Room {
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
  return [box.left - left, box.top - top, right - box.right, bottom - box.bottom].map((px) => Math.max(0, px * unitsPerPixel)) as unknown as Room;
}

const fits = new Map<string, Fit>();

/** How much of a move's travel away from standing keeps it inside the room, across and up and down (1 all of it, 0 none). */
export function fitFor(move: Move, body: TakoBodyId, room: Room): Fit {
  const asked = `${move.name} ${body} ${room.map(Math.round).join(" ")}`;
  let fit = fits.get(asked);
  if (fit) return fit;
  const home = standingOf(body), kept = [1, 1];
  for (let i = 0; i <= move.seconds * SAMPLES_PER_SECOND; i += 1) {
    const now = drawnOf(move.keyAt(i / SAMPLES_PER_SECOND), body), low = [BOX.left - room[0], BOX.top - room[1]], high = [BOX.right + room[2], BOX.bottom + room[3]];
    for (const axis of [0, 1]) {
      const travelled = now.middle[axis]! - home.middle[axis]!, over = travelled < 0 ? low[axis]! - now.low[axis]! : now.high[axis]! - high[axis]!;
      if (over > 0 && Math.abs(travelled) > 1e-6) kept[axis] = Math.min(kept[axis]!, Math.max(0, 1 - over / Math.abs(travelled)));
    }
  }
  fit = [kept[0]!, kept[1]!];
  fits.set(asked, fit);
  return fit;
}
