import { degreesIn } from "./angles.ts";
import { all, callIn, lengthIn, lengthText, numberIn, split, type Length } from "./lengths.ts";

export type Transform =
  | { does: "translate"; x: Length; y: Length }
  | { does: "rotate"; degrees: number }
  | { does: "scale" | "skew"; x: number; y: number };

const moveIn = (text: string) => lengthIn(text, { percent: true, negative: true }) as Length | null;

function timesIn(text: string): number | null {
  const share = text.endsWith("%") ? numberIn(text.slice(0, -1)) : null;
  return share === null ? numberIn(text) : share / 100;
}

function rotate(angle: string): Transform | null {
  const degrees = degreesIn(angle);
  return degrees === null ? null : { does: "rotate", degrees };
}

function translate(across: string, down: string): Transform | null {
  const x = moveIn(across), y = moveIn(down);
  return x === null || y === null ? null : { does: "translate", x, y };
}

const by = (does: "scale" | "skew", read: (text: string) => number | null) => (across: string, down: string): Transform | null => {
  const x = read(across), y = read(down);
  return x === null || y === null ? null : { does, x, y };
};
const scale = by("scale", timesIn), skew = by("skew", degreesIn);

const ON_ONE_AXIS = new Map<string, (amount: string) => Transform | null>([
  ["rotate", rotate], ["rotateZ", rotate],
  ["translateX", (x) => translate(x, "0")], ["translateY", (y) => translate("0", y)],
  ["scaleX", (x) => scale(x, "1")], ["scaleY", (y) => scale("1", y)],
  ["skewX", (x) => skew(x, "0")], ["skewY", (y) => skew("0", y)],
]);
const ON_BOTH = new Map<string, (x: string, y?: string) => Transform | null>([
  ["translate", (x, y = "0") => translate(x, y)], ["scale", (x, y = x) => scale(x, y)], ["skew", (x, y = "0") => skew(x, y)],
]);

function stepIn(text: string): Transform | null {
  const { name, args } = callIn(text) ?? { name: "", args: [] };
  if (args.length === 1) return (ON_ONE_AXIS.get(name) ?? ON_BOTH.get(name))?.(args[0]!) ?? null;
  return args.length === 2 ? ON_BOTH.get(name)?.(args[0]!, args[1]) ?? null : null;
}

export const transformIn = (text: string): Transform[] | null => all(split(text, " ").map(stepIn));

export const transformText = (steps: readonly Transform[]): string => steps.map((step) => {
  switch (step.does) {
    case "translate": return `translate(${lengthText(step.x)}, ${lengthText(step.y)})`;
    case "rotate": return `rotate(${step.degrees}deg)`;
    case "scale": return `scale(${step.x}, ${step.y})`;
    case "skew": return `skew(${step.x}deg, ${step.y}deg)`;
  }
}).join(" ");
