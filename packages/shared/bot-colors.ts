import { ELECTRIC } from "./pixel-bodies.ts";
import type { TakoColor } from "./wire.ts";

/** The paint of a mascot's body in each bot colour: the electric palette, so a pixel bot reads at 16 px. */
export const MASCOT_INK: Record<TakoColor, string> = {
  green: ELECTRIC.emerald,
  blue: ELECTRIC.blue,
  red: "#ef3a3f",
  orange: ELECTRIC.tangerine,
  purple: ELECTRIC.violet,
  cyan: ELECTRIC.sky,
  pink: ELECTRIC.pink,
  yellow: ELECTRIC.sun,
  teal: ELECTRIC.mint,
  coral: ELECTRIC.coral,
  brown: "#a8672f",
  silver: "#a3aab3",
  chrome: "#b3bac4",
  plum: "#604878",
  lavender: "#9078c0",
  indigo: "#4744e2",
  lime: "#7ac70f",
  grey: "#786c90",
};
