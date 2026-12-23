import type { CanvasKit, Shader } from "canvaskit-wasm";
import type { ConicGradient, Gradient, LinearGradient, Position, RadialGradient, Stop } from "./css/background.ts";
import { pixelsOf } from "./css/lengths.ts";
import type { Area } from "./shapes.ts";

const CORNER_SIDES = { "top left": [-1, -1], "top right": [1, -1], "bottom right": [1, 1], "bottom left": [-1, 1] } as const;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Browsers mix colours with their opacity counted in, so a gradient to `transparent` never turns grey. */
const MIX_WITH_OPACITY = 1;
const SMALLEST_RADIUS = 1e-3;

function placesOf(stops: readonly Stop[], length: number): number[] {
  const places = stops.map(({ at }, i) => {
    if (at !== undefined) return typeof at === "string" ? parseFloat(at) / 100 : at / length;
    return i === 0 ? 0 : i === stops.length - 1 ? 1 : undefined;
  });
  let last = -Infinity;
  for (const [i, place] of places.entries()) if (place !== undefined) places[i] = last = Math.max(last, place);
  return places.map((place, i) => {
    if (place !== undefined) return place;
    const before = places.findLastIndex((each, at) => at < i && each !== undefined), after = places.findIndex((each, at) => at > i && each !== undefined);
    return places[before]! + ((places[after]! - places[before]!) * (i - before)) / (after - before);
  });
}

function directionOf({ to }: LinearGradient, { w, h }: Area): [x: number, y: number] {
  if (typeof to === "number") return [Math.sin(radians(to)), -Math.cos(radians(to))];
  const [x, y] = CORNER_SIDES[to], length = Math.hypot(w, h);
  return [(x * h) / length, (y * w) / length];
}

function radiiOf({ circle, size, at }: RadialGradient, { w, h }: Area): [x: number, y: number] {
  if (typeof size !== "string") return [pixelsOf(size[0], w), pixelsOf(size[1], h)];
  const x = pixelsOf(at[0], w), y = pixelsOf(at[1], h);
  const pick = size.startsWith("closest") ? Math.min : Math.max;
  const across = pick(Math.abs(x), Math.abs(w - x)), down = pick(Math.abs(y), Math.abs(h - y));
  if (size.endsWith("side")) return circle ? [pick(across, down), pick(across, down)] : [across, down];
  return circle ? [Math.hypot(across, down), Math.hypot(across, down)] : [across * Math.SQRT2, down * Math.SQRT2];
}

export function shaderOf(CK: CanvasKit, gradient: Gradient, area: Area): Shader {
  const colors = gradient.stops.map(({ color }) => CK.parseColorString(color));
  const pointAt = ([x, y]: Position): [number, number] => [area.x + pixelsOf(x, area.w), area.y + pixelsOf(y, area.h)];

  function linear(line: LinearGradient): Shader {
    const [x, y] = directionOf(line, area), length = Math.abs(area.w * x) + Math.abs(area.h * y);
    const places = placesOf(line.stops, length), first = Math.min(0, places[0]!), last = Math.max(1, places.at(-1)!);
    const [left, top] = pointAt(["50%", "50%"]);
    const pointAlong = (share: number): [number, number] => [left + (share - 0.5) * x * length, top + (share - 0.5) * y * length];
    return CK.Shader.MakeLinearGradient(pointAlong(first), pointAlong(last), colors, places.map((place) => (place - first) / (last - first)), CK.TileMode.Clamp, undefined, MIX_WITH_OPACITY);
  }

  function radial(circles: RadialGradient): Shader {
    const [x, y] = pointAt(circles.at), [across, down] = radiiOf(circles, area).map((radius) => Math.max(radius, SMALLEST_RADIUS)) as [number, number];
    const places = placesOf(circles.stops, across), last = Math.max(1, places.at(-1)!);
    const squeezed = CK.Matrix.scaled(1, down / across, x, y);
    return CK.Shader.MakeRadialGradient([x, y], across * last, colors, places.map((place) => place / last), CK.TileMode.Clamp, squeezed, MIX_WITH_OPACITY);
  }

  function conic(turn: ConicGradient): Shader {
    const [x, y] = pointAt(turn.at);
    const fromTheTop = CK.Matrix.rotated(radians(turn.from - 90), x, y);
    return CK.Shader.MakeSweepGradient(x, y, colors, placesOf(turn.stops, 1), CK.TileMode.Clamp, fromTheTop, MIX_WITH_OPACITY);
  }

  switch (gradient.kind) {
    case "linear": return linear(gradient);
    case "radial": return radial(gradient);
    case "conic": return conic(gradient);
  }
}
