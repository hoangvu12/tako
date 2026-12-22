import type { Design, DesignNode } from "../design/design.ts";
import { DEFAULT_FONT } from "./fonts.ts";
import type { DesignValues } from "./values.ts";

const PLAIN = {
  color: "#000000", fontFamily: DEFAULT_FONT, fontSize: 16, fontWeight: 400, fontStyle: "normal",
  letterSpacing: 0, textTransform: "none", textDecoration: "none",
} as const satisfies DesignValues;

export type Letters = Required<Pick<DesignValues, keyof typeof PLAIN>> & { letterSpacing: number } & Pick<DesignNode, "fonts">;

export interface Run { text: string; letters: Letters }

const CASES = {
  none: (text: string) => text,
  uppercase: (text: string) => text.toUpperCase(),
  lowercase: (text: string) => text.toLowerCase(),
  capitalize: (text: string) => text.replace(/(?<![\p{L}\p{N}\p{M}'’])\p{L}/gu, (letter) => letter.toUpperCase()),
};

export function lettersOf(node: DesignNode, around: Letters = PLAIN): Letters {
  const own = Object.fromEntries(Object.keys(PLAIN).filter((name) => name in node).map((name) => [name, node[name as keyof typeof PLAIN]]));
  const letters = { ...around, ...own, fonts: node.fonts } as Letters;
  return { ...letters, letterSpacing: typeof letters.letterSpacing === "string" ? parseFloat(letters.letterSpacing) * letters.fontSize : letters.letterSpacing };
}

export const wordsAsDrawn = ({ text = "" }: DesignNode, { textTransform }: Letters): string => CASES[textTransform](text);

export function runsOf(design: Design, node: DesignNode, around?: Letters): Run[] {
  const letters = lettersOf(node, around);
  if (node.children) return node.children.flatMap((id) => runsOf(design, design.nodes[id]!, letters));
  return [{ text: wordsAsDrawn(node, letters), letters }];
}
