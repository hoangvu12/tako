import { numberIn } from "./lengths.ts";

const DEGREES_PER = new Map([["deg", 1], ["grad", 0.9], ["rad", 180 / Math.PI], ["turn", 360]]);

export function degreesIn(text: string): number | null {
  const unit = /[a-z]*$/.exec(text)![0];
  const amount = numberIn(text.slice(0, text.length - unit.length)), degrees = DEGREES_PER.get(unit);
  if (amount === null || degrees === undefined) return amount === 0 && !unit ? 0 : null;
  return amount * degrees;
}
