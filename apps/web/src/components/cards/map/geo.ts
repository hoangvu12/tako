export interface LatLon { lat: number; lon: number }
export interface Camera { centre: LatLon; zoom: number }
export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
/** The part of the map that must stay clear of controls and tiles, as distances from each edge. */
export interface Insets { top: number; right: number; bottom: number; left: number }

const TILE = 512;
export const MOST_ZOOM = 19;
const MOST_FIT_ZOOM = 16;
const ONE_PLACE_ZOOM = 15;
const GROUP_WITHIN = 30;

const worldSize = (zoom: number): number => TILE * 2 ** zoom;

function onWorld({ lat, lon }: LatLon, zoom: number): Point {
  const sine = Math.sin(lat * Math.PI / 180);
  return { x: (lon + 180) / 360 * worldSize(zoom), y: (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * worldSize(zoom) };
}

function fromWorld({ x, y }: Point, zoom: number): LatLon {
  const turn = Math.PI * (1 - 2 * y / worldSize(zoom));
  return { lat: Math.atan(Math.sinh(turn)) * 180 / Math.PI, lon: x / worldSize(zoom) * 360 - 180 };
}

export const leastZoom = (width: number): number => Math.max(1, Math.log2(width / 256));

/** Where a position lands inside a map of `size` looking through `camera`, in px from its top left. */
export function onScreen(position: LatLon, { centre, zoom }: Camera, { width, height }: Size): Point {
  const [at, middle] = [onWorld(position, zoom), onWorld(centre, zoom)];
  return { x: at.x - middle.x + width / 2, y: at.y - middle.y + height / 2 };
}

/** The camera that shows every position inside the map's clear part, as close as that allows. */
export function cameraFitting(positions: readonly LatLon[], size: Size, clear: Insets): Camera {
  const flat = positions.map((position) => onWorld(position, 0));
  const [left, right] = [Math.min(...flat.map(({ x }) => x)), Math.max(...flat.map(({ x }) => x))];
  const [top, bottom] = [Math.min(...flat.map(({ y }) => y)), Math.max(...flat.map(({ y }) => y))];
  const room = { width: Math.max(1, size.width - clear.left - clear.right), height: Math.max(1, size.height - clear.top - clear.bottom) };
  const fits = Math.log2(Math.min(room.width / (right - left), room.height / (bottom - top)));
  const zoom = positions.length === 1 ? ONE_PLACE_ZOOM : Math.max(leastZoom(size.width), Math.min(MOST_FIT_ZOOM, fits));
  const scale = 2 ** zoom;
  const middle = { x: (left + right) / 2 * scale + (clear.right - clear.left) / 2, y: (top + bottom) / 2 * scale + (clear.bottom - clear.top) / 2 };
  return { centre: fromWorld(middle, zoom), zoom };
}

export interface Placed<Pin> { pins: Pin[]; at: Point }

/** Pins closer than a pin's width share one spot, in the order given. */
export function grouped<Pin>(pins: readonly Pin[], spotOf: (pin: Pin) => Point): Placed<Pin>[] {
  const groups: Placed<Pin>[] = [];
  for (const pin of pins) {
    const at = spotOf(pin);
    const near = groups.find((group) => Math.hypot(group.at.x - at.x, group.at.y - at.y) < GROUP_WITHIN);
    if (!near) groups.push({ pins: [pin], at });
    else {
      near.at = { x: (near.at.x * near.pins.length + at.x) / (near.pins.length + 1), y: (near.at.y * near.pins.length + at.y) / (near.pins.length + 1) };
      near.pins.push(pin);
    }
  }
  return groups;
}

export interface Rect { left: number; top: number; width: number; height: number }

export const overlaps = (a: Rect, b: Rect): boolean => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
