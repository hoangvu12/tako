export interface BoxDip {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Seat extends Edges {
  up: boolean;
}

export interface ChosenSize {
  width?: number;
  height?: number;
}

export interface Stand {
  left: number;
  edge: number;
  up: boolean;
}

export type Direction = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

export const BAR = Object.freeze({ width: 315, homeWidth: 625, widest: 495, height: 54, tallest: 224 });
export const CHAT = Object.freeze({ width: 625, height: 392 });
const LEAST = Object.freeze({ width: 360, height: 280 });
const WORK_AREA_INSET = 8, SHADOW_ROOM = 41, BELOW_PICK = 12, TAG_AND_GAP = 56.5, HOME_TOP = 0.22;
const RING = Object.freeze({ outside: 8, inside: 2 });

const between = (value: number, least: number, most: number) => Math.max(least, Math.min(value, most));

export const edgesOf = ({ x, y, width, height }: BoxDip): Edges => ({ left: x, top: y, right: x + width, bottom: y + height });

export const insetOf = ({ left, top, right, bottom }: Edges): Edges => ({
  left: left + WORK_AREA_INSET, top: top + WORK_AREA_INSET, right: right - WORK_AREA_INSET, bottom: bottom - WORK_AREA_INSET,
});

export function seatBeside(pick: Edges | null, work: Edges, barHeight: number): Seat {
  const area = insetOf(work), width = pick ? BAR.width : BAR.homeWidth;
  const left = Math.round(between(pick ? pick.left - 1.5 : (work.left + work.right - width) / 2, area.left, area.right - width));
  const { edge, up } = pick ? edgeBeside(pick, area) : { edge: Math.round(work.top + (work.bottom - work.top) * HOME_TOP + SHADOW_ROOM), up: false };
  return { left, right: area.right, top: up ? edge - barHeight : edge, bottom: up ? edge : edge + barHeight, up };
}

function edgeBeside(pick: Edges, area: Edges) {
  const below = Math.max(area.top, Math.round(pick.bottom + BELOW_PICK)), above = Math.round(pick.top - TAG_AND_GAP);
  if (below + BAR.tallest <= area.bottom) return { edge: below, up: false };
  return { edge: above - BAR.tallest >= area.top ? Math.min(above, area.bottom) : area.bottom, up: true };
}

export function bringInto<Box extends Edges>(work: Edges, box: Box): Box {
  const right = Math.max(work.left - box.left, Math.min(0, work.right - box.right)), down = Math.max(work.top - box.top, Math.min(0, work.bottom - box.bottom));
  return { ...box, left: box.left + right, right: box.right + right, top: box.top + down, bottom: box.bottom + down };
}

export function placeChat(seat: Seat, area: Edges, size: ChosenSize): Stand & { width: number; height: number } {
  const width = Math.min(size.width ?? CHAT.width, area.right - area.left), wanted = Math.min(size.height ?? CHAT.height, area.bottom - area.top);
  const above = seat.bottom - area.top, below = area.bottom - seat.top;
  const up = seat.up ? above >= wanted || above > below : below < wanted && above > below;
  const height = size.height ? wanted : Math.min(wanted, Math.floor(up ? above : below));
  return {
    left: seat.left + width <= area.right ? seat.left : Math.max(area.left, seat.right - width),
    edge: up ? Math.max(seat.bottom, area.top + height) : Math.min(seat.top, area.bottom - height),
    up, width, height,
  };
}

export function seatWherePut(box: Edges, work: Edges, size: ChosenSize): Seat {
  const { up } = placeChat({ ...box, up: false }, work, size);
  return { ...box, up };
}

export function distanceOutside(box: Edges, radius: number, x: number, y: number): number {
  const across = Math.max(box.left - x, x - box.right) + radius, down = Math.max(box.top - y, y - box.bottom) + radius;
  return Math.hypot(Math.max(across, 0), Math.max(down, 0)) + Math.min(Math.max(across, down), 0) - radius;
}

export function edgeUnder(box: Edges, radius: number, x: number, y: number): Direction | null {
  const distance = distanceOutside(box, radius, x, y);
  if (distance < -RING.inside || distance > RING.outside) return null;
  const down = y < box.top + radius ? "n" : y > box.bottom - radius ? "s" : "", across = x < box.left + radius ? "w" : x > box.right - radius ? "e" : "";
  return `${down}${across}` as Direction;
}

export function resize(box: Edges, direction: Direction, by: { x: number; y: number }, work: Edges): Edges {
  const width = Math.min(LEAST.width, box.right - box.left), height = Math.min(LEAST.height, box.bottom - box.top);
  return {
    left: direction.includes("w") ? between(box.left + by.x, work.left, box.right - width) : box.left,
    right: direction.includes("e") ? between(box.right + by.x, box.left + width, work.right) : box.right,
    top: direction.startsWith("n") ? between(box.top + by.y, work.top, box.bottom - height) : box.top,
    bottom: direction.startsWith("s") ? between(box.bottom + by.y, box.top + height, work.bottom) : box.bottom,
  };
}

export function reachOf({ left, edge, up }: Stand, width: number, height: number): BoxDip {
  return { x: Math.floor(left) - SHADOW_ROOM, y: Math.floor(up ? edge - height : edge) - SHADOW_ROOM, width: Math.ceil(width) + 2 * SHADOW_ROOM + 1, height: Math.ceil(height) + 2 * SHADOW_ROOM + 1 };
}
