import type { Point } from "../../../../../../packages/shared/design-drawing/parts";
import type { DesignBox, DesignView } from "./renderer";

export type Size = { width: number; height: number };

const ZOOM_MIN = 0.05;
const ZOOM_MAX = 4;
const FIT_MARGIN = { top: 100, bottom: 70, side: 34 };

const clampZoom = (zoom: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));

export function pan(view: DesignView, dx: number, dy: number): DesignView {
  return { ...view, x: view.x - dx / view.zoom, y: view.y - dy / view.zoom };
}

export function zoomAt(view: DesignView, at: Point, factor: number): DesignView {
  const zoom = clampZoom(view.zoom * factor);
  return { x: view.x + at.x / view.zoom - at.x / zoom, y: view.y + at.y / view.zoom - at.y / zoom, zoom };
}

export function around(boxes: Iterable<DesignBox>): DesignBox {
  const all = [...boxes];
  const x = Math.min(...all.map((box) => box.x)), y = Math.min(...all.map((box) => box.y));
  return { x, y, w: Math.max(...all.map((box) => box.x + box.w)) - x, h: Math.max(...all.map((box) => box.y + box.h)) - y };
}

export function fit(boxes: DesignBox[], size: Size, largest = 1): DesignView {
  const middle = { x: size.width / 2, y: (size.height + FIT_MARGIN.top - FIT_MARGIN.bottom) / 2 };
  const { x: left, y: top, w: width, h: height } = around(boxes);
  const zoom = clampZoom(Math.min(largest, (size.width - FIT_MARGIN.side * 2) / width, (size.height - FIT_MARGIN.top - FIT_MARGIN.bottom) / height));
  return { x: left + width / 2 - middle.x / zoom, y: top + height / 2 - middle.y / zoom, zoom };
}

export function resized(view: DesignView, from: Size, to: Size): DesignView {
  return pan(view, (to.width - from.width) / 2, (to.height - from.height) / 2);
}

export function between(from: DesignView, to: DesignView, done: number): DesignView {
  const mix = (a: number, b: number) => a + (b - a) * done;
  const pixelSize = mix(1 / from.zoom, 1 / to.zoom);
  return { x: mix(from.x, to.x), y: mix(from.y, to.y), zoom: 1 / pixelSize };
}
