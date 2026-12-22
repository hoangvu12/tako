import type { RRect } from "canvaskit-wasm";
import { four, lengthsIn, pixelsOf, type Length } from "./css/lengths.ts";

export type Point = [x: number, y: number];
export type Four<Item = number> = [Item, Item, Item, Item];

export interface Area { x: number; y: number; w: number; h: number }

export interface Shape extends Area { corners: Four<Point> }

export function cornersOf(radius: number | string, w: number, h: number): Four<Point> {
  const corners = four(lengthsIn(String(radius), 4, { percent: true }) as Length[]).map((each): Point => [pixelsOf(each, w), pixelsOf(each, h)]) as Four<Point>;
  const [topLeft, topRight, bottomRight, bottomLeft] = corners;
  const [across, down] = [w || 1, h || 1];
  const tooLong = Math.max(1, (topLeft[0] + topRight[0]) / across, (bottomLeft[0] + bottomRight[0]) / across, (topLeft[1] + bottomLeft[1]) / down, (topRight[1] + bottomRight[1]) / down);
  return corners.map(([x, y]) => [x / tooLong, y / tooLong]) as Four<Point>;
}

const roundCorner = (radii: Point): Point => (radii[0] > 0 && radii[1] > 0 ? radii : [0, 0]);

export function shrunk({ x, y, w, h, corners }: Shape, [top, right, bottom, left]: Four): Shape {
  const by: Four<Point> = [[left, top], [right, top], [right, bottom], [left, bottom]];
  return {
    x: x + left, y: y + top, w: Math.max(0, w - left - right), h: Math.max(0, h - top - bottom),
    corners: corners.map(([across, down], i) => roundCorner([across - by[i]![0], down - by[i]![1]])) as Four<Point>,
  };
}

/** As CSS has it: outwards a small corner grows less than the edge, so a nearly square box keeps a nearly square shadow. */
export function grown(shape: Shape, by: number): Shape {
  if (by <= 0) return shrunk(shape, [-by, -by, -by, -by]);
  const radius = (each: number) => (each >= by ? each + by : each + by * (1 + (each / by - 1) ** 3));
  return { ...shrunk(shape, [-by, -by, -by, -by]), corners: shape.corners.map(([x, y]) => (x || y ? [radius(x), radius(y)] : [0, 0])) as Four<Point> };
}

export const moved = (shape: Shape, { x, y }: { x: number; y: number }): Shape => ({ ...shape, x: shape.x + x, y: shape.y + y });

export const square = ({ x, y, w, h }: Area): Shape => ({ x, y, w, h, corners: [[0, 0], [0, 0], [0, 0], [0, 0]] });

export const rounded = ({ x, y, w, h, corners }: Shape): RRect => Float32Array.of(x, y, x + w, y + h, ...corners.flat());
