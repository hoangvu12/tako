import { degreesIn } from "./angles.ts";
import { cssColor } from "./color.ts";
import { all, callIn, lengthIn, lengthsIn, lengthText, split, type Length } from "./lengths.ts";

export interface Stop { color: string; at?: Length }
export type Position = [x: Length, y: Length];

const SIZES = ["closest-side", "farthest-side", "closest-corner", "farthest-corner"] as const;
export type RadialSize = (typeof SIZES)[number] | [Length, Length];

export interface LinearGradient { kind: "linear"; to: number | Corner; stops: Stop[] }
export interface RadialGradient { kind: "radial"; circle: boolean; size: RadialSize; at: Position; stops: Stop[] }
export interface ConicGradient { kind: "conic"; from: number; at: Position; stops: Stop[] }
export type Gradient = LinearGradient | RadialGradient | ConicGradient;

export interface Background { gradients: Gradient[]; color?: string }

const SIDES = new Map([["top", 0], ["right", 90], ["bottom", 180], ["left", 270]]);
const IN_WORDS = new Map<string, Length>([["left", "0%"], ["top", "0%"], ["center", "50%"], ["right", "100%"], ["bottom", "100%"]]);
const CORNERS = ["top left", "top right", "bottom right", "bottom left"] as const;
export type Corner = (typeof CORNERS)[number];
const CENTER: Position = ["50%", "50%"];

function directionIn(text: string): number | Corner | null {
  if (!text.startsWith("to ")) return degreesIn(text);
  const words = split(text.slice(3), " ");
  return SIDES.get(words.join(" ")) ?? CORNERS.find((corner) => corner === words.join(" ") || corner === [...words].reverse().join(" ")) ?? null;
}

export function positionIn(text: string): Position | null {
  const words = split(text, " ");
  if (words.length > 2) return null;
  const upright = words[0] === "top" || words[0] === "bottom" || words[1] === "left" || words[1] === "right";
  const [x = "center", y = "center"] = upright ? [words[1], words[0]] : words;
  if (["top", "bottom"].includes(x) || ["left", "right"].includes(y)) return null;
  return all([x, y].map((word) => IN_WORDS.get(word) ?? alongIn(word))) as Position | null;
}

function stopsIn(args: string[], placeIn: (text: string) => Length | null): Stop[] | null {
  const stops = all(args.map((arg) => {
    const [first, ...places] = split(arg, " ");
    const color = cssColor(first!);
    const at = all(places.map(placeIn));
    if (!color || !at || at.length > 2) return null;
    return at.length ? at.map((place): Stop => ({ color, at: place })) : [{ color }];
  }))?.flat();
  return stops && stops.length > 1 ? stops : null;
}

const alongIn = (text: string) => lengthIn(text, { percent: true, negative: true }) as Length | null;

function aroundIn(text: string): Length | null {
  const degrees = degreesIn(text);
  if (degrees !== null) return `${degrees / 3.6}%`;
  return text.endsWith("%") ? alongIn(text) : null;
}

function linearIn(args: string[]): Gradient | null {
  const to = directionIn(args[0]!);
  const stops = stopsIn(to === null ? args : args.slice(1), alongIn);
  return stops && { kind: "linear", to: to ?? 180, stops };
}

const [SHAPE_THEN_PLACE, ANGLE_THEN_PLACE] = [/^(.*?)(?:\s*\bat (.+))?$/, /^(?:from (\S+))?(?:\s*\bat (.+))?$/];

function shapeIn(text: string): Pick<RadialGradient, "circle" | "size"> | null {
  const words = split(text, " ").filter(Boolean);
  const shape = words.find((word) => word === "circle" || word === "ellipse");
  const rest = words.filter((word) => word !== shape);
  const circle = shape === "circle" || (!shape && rest.length === 1 && lengthIn(rest[0]!) !== null);
  if (!rest.length) return { circle, size: "farthest-corner" };
  const named = SIZES.find((size) => size === rest.join(" "));
  if (named) return { circle, size: named };
  const lengths = lengthsIn(rest.join(" "), 2, { percent: !circle }) as Length[] | null;
  return lengths?.length === (circle ? 1 : 2) ? { circle, size: [lengths[0]!, lengths.at(-1)!] } : null;
}

function radialIn(args: string[]): Gradient | null {
  if (cssColor(split(args[0]!, " ")[0]!)) return radialIn(["ellipse", ...args]);
  const [, before = "", after] = SHAPE_THEN_PLACE.exec(args[0]!)!;
  const shape = shapeIn(before), at = after ? positionIn(after) : CENTER, stops = stopsIn(args.slice(1), alongIn);
  return shape && at && stops && { kind: "radial", ...shape, at, stops };
}

function conicIn(args: string[]): Gradient | null {
  if (cssColor(split(args[0]!, " ")[0]!)) return conicIn(["from 0deg", ...args]);
  const match = ANGLE_THEN_PLACE.exec(args[0]!);
  const from = degreesIn(match?.[1] ?? "0"), at = match?.[2] ? positionIn(match[2]) : CENTER, stops = stopsIn(args.slice(1), aroundIn);
  return match && from !== null && at && stops ? { kind: "conic", from, at, stops } : null;
}

const GRADIENTS = new Map([["linear-gradient", linearIn], ["radial-gradient", radialIn], ["conic-gradient", conicIn]]);

export function backgroundIn(text: string): Background | null {
  const layers = split(text, ",");
  const color = cssColor(layers.at(-1)!);
  const gradients = all((color ? layers.slice(0, -1) : layers).map((layer) => {
    const call = callIn(layer);
    return (call && GRADIENTS.get(call.name)?.(call.args)) ?? null;
  }));
  return gradients && { gradients, ...(color ? { color } : {}) };
}

function gradientText(gradient: Gradient): string {
  const place = (at: Position) => (at.every((share) => share === "50%") ? "" : ` at ${at.map(lengthText).join(" ")}`);
  const head = () => {
    switch (gradient.kind) {
      case "linear": return typeof gradient.to === "number" ? `${gradient.to}deg` : `to ${gradient.to}`;
      case "radial": return `${gradient.circle ? "circle" : "ellipse"} ${typeof gradient.size === "string" ? gradient.size : gradient.size.slice(gradient.circle ? 1 : 0).map(lengthText).join(" ")}${place(gradient.at)}`;
      case "conic": return `from ${gradient.from}deg${place(gradient.at)}`;
    }
  };
  return `${gradient.kind}-gradient(${[head(), ...gradient.stops.map(({ color, at }) => (at === undefined ? color : `${color} ${lengthText(at)}`))].join(", ")})`;
}

export const backgroundText = ({ gradients, color }: Background): string => [...gradients.map(gradientText), ...(color ? [color] : [])].join(", ");
