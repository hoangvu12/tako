import type { Point, SeenPart } from "../../../../../../packages/shared/design-drawing/parts";
import { inCanvasOrder } from "../../../../../../packages/shared/design/canvas-order";
import type { DesignBox, DesignView } from "./renderer";

export const screenAt = (boxes: ReadonlyMap<string, DesignBox>, { x, y }: Point): string | undefined =>
  [...boxes].findLast(([, box]) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h)?.[0];

export function screensInView(boxes: ReadonlyMap<string, DesignBox>, { x, y, zoom }: DesignView, surface: { width: number; height: number }): string[] {
  const right = x + surface.width / zoom, bottom = y + surface.height / zoom;
  const inView = [...boxes].filter(([, box]) => box.x < right && box.x + box.w > x && box.y < bottom && box.y + box.h > y);
  return inCanvasOrder(inView.map(([id, box]) => ({ id, ...box }))).map(({ id }) => id);
}

export const cornersOf = ({ x, y, w, h }: DesignBox): Point[] => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];

export function grown(corners: readonly Point[], by: number): Point[] {
  return corners.map((corner, i) => {
    const pushed = { ...corner };
    for (const next of [corners.at(i - 1)!, corners[(i + 1) % corners.length]!]) {
      const length = Math.hypot(corner.x - next.x, corner.y - next.y) || 1;
      pushed.x += (by * (corner.x - next.x)) / length;
      pushed.y += (by * (corner.y - next.y)) / length;
    }
    return pushed;
  });
}

export const topRightOf = (corners: readonly Point[]): Point => corners.reduce((best, corner) => (corner.x - corner.y > best.x - best.y ? corner : best));

export function sideBySide(places: readonly Point[], width: number): Point[] {
  const placed: Point[] = [];
  for (const { x, y } of places) {
    const place = { x, y };
    while (placed.some((other) => Math.hypot(other.x - place.x, other.y - place.y) < width)) place.x -= width;
    placed.push(place);
  }
  return placed;
}

function isInside({ x, y }: Point, corners: readonly Point[]): boolean {
  const sides = corners.map((from, i) => {
    const to = corners[(i + 1) % corners.length]!;
    return (to.x - from.x) * (y - from.y) - (to.y - from.y) * (x - from.x);
  });
  return sides.every((side) => side > 0) || sides.every((side) => side < 0);
}

function trailTo(point: Point, part: SeenPart): SeenPart[] {
  const inside = isInside(point, part.cornersOnCanvas);
  if (part.cutsOff && !inside) return [];
  for (const child of part.childrenBackToFront.toReversed()) {
    const trail = trailTo(point, child);
    if (trail.length) return [part, ...trail];
  }
  return inside ? [part] : [];
}

const isPlateWithOneLabel = ({ node, childrenBackToFront: [label, ...others] }: SeenPart) =>
  label?.node.type === "text" && !others.length && (node.background !== undefined || node.border !== undefined);

export function partAt(point: Point, screen: SeenPart): SeenPart | undefined {
  const trail = trailTo(point, screen), around = trail.at(-2);
  return around && around !== screen && isPlateWithOneLabel(around) ? around : trail.at(-1);
}

export function partWithId(id: string, part: SeenPart): SeenPart | undefined {
  if (part.node.id === id) return part;
  for (const child of part.childrenBackToFront) {
    const found = partWithId(id, child);
    if (found) return found;
  }
  return undefined;
}
