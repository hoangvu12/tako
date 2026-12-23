import { cssColor } from "./color.ts";
import { all, lengthText, pixelsIn, split } from "./lengths.ts";

const STYLES = ["solid", "dashed", "dotted"] as const;

export interface Border { width: number; style: (typeof STYLES)[number]; color: string }

export function borderIn(text: string): Border | null {
  const parts = split(text, " ");
  const width = parts.map(pixelsIn).find((pixels) => pixels !== null);
  const style = STYLES.find((each) => parts.includes(each));
  const color = parts.map(cssColor).find((each) => each !== null);
  return parts.length === 3 && width !== undefined && width >= 0 && style && color ? { width, style, color } : null;
}

export const borderText = ({ width, style, color }: Border): string => `${lengthText(width)} ${style} ${color}`;

export interface Shadow { inset: boolean; x: number; y: number; blur: number; spread: number; color: string }

function shadowIn(text: string): Shadow | null {
  const parts = split(text, " ");
  const color = parts.map(cssColor).find((each) => each !== null);
  const lengths = parts.map(pixelsIn).filter((pixels) => pixels !== null);
  const inset = parts.includes("inset");
  const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
  const complete = lengths.length > 1 && lengths.length < 5 && parts.length === lengths.length + (inset ? 2 : 1);
  return color && complete && blur >= 0 ? { inset, x, y, blur, spread, color } : null;
}

export const shadowsIn = (text: string): Shadow[] | null => all(split(text, ",").map(shadowIn));

export const shadowsText = (shadows: readonly Shadow[]): string => shadows.map(({ inset, x, y, blur, spread, color }) =>
  [...(inset ? ["inset"] : []), ...[x, y, blur, ...(spread ? [spread] : [])].map(lengthText), color].join(" ")).join(", ");
