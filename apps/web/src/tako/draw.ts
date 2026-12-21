import { takoBodyId, takoLookId } from "../../../../packages/shared/tako-looks.ts";
import type { TakoFrame } from "./animator.ts";
import type { Point } from "./puppet/key.ts";
import { REST } from "./puppet/rest.ts";
import { FLOOR, INK } from "./puppet/style.ts";
import { drawTako, type TakoDress } from "./puppet/tako.ts";

export const TAKO_VIEWBOX = "-42 -82 84 84";
/** The standing tako in the view box: 0.75 view units to a frame pixel, its floor's middle just above the box's bottom middle. */
const PLACED = `translate(0 -1.5) scale(0.75) translate(${-FLOOR[0]} ${-FLOOR[1]})`;

export const TAKO_LINE = INK.line;
export const SMALL_SLOT_PX = 48;

const attributeSafe = (css: string) => css.replace(/["<>&]/g, "");

const KEPT_DRAWINGS = 256;
const standing = new Map<string, string>();

export interface TakoPaint {
  ink: string;
  face?: string;
  look?: string | null;
  body?: string | null;
}

export function smallSlotGrowth(body: string | null | undefined): number {
  return takoBodyId(body) === "tiny" ? 1.25 : 1;
}

const dressOf = (paint: TakoPaint): TakoDress => ({ ink: attributeSafe(paint.ink), faceInk: attributeSafe(paint.face ?? TAKO_LINE), body: takoBodyId(paint.body), look: takoLookId(paint.look) });

/**
 * One frame of a bot's tako as SVG markup in TAKO_VIEWBOX, moved by `shift` view units. The standing drawing is drawn once per bot and
 * face, and kept.
 */
export function takoMarkup({ key, face, around }: TakoFrame, paint: TakoPaint, id: string, shift: Point = [0, 0]): string {
  const dress = dressOf(paint);
  if (key !== REST) return `<g transform="translate(${shift[0].toFixed(2)} ${shift[1].toFixed(2)}) ${PLACED}">${drawTako(key, dress, face, id)}${around?.(dress.body) ?? ""}</g>`;
  const asked = [dress.body, dress.look, dress.ink, dress.faceInk, face.face, face.eyesOpen, id].join(" ");
  let drawn = standing.get(asked);
  if (drawn === undefined) {
    drawn = `<g transform="${PLACED}">${drawTako(REST, dress, face, id)}</g>`;
    if (standing.size >= KEPT_DRAWINGS) standing.clear();
    standing.set(asked, drawn);
  }
  return drawn;
}

const DARK_SURFACE_INK: Record<string, string> = { "#604878": "--tako-plum", "#4744e2": "--tako-indigo" };

export function surfaceInk(ink: string): string {
  const variable = DARK_SURFACE_INK[ink.toLowerCase()];
  return variable ? `var(${variable}, ${ink})` : ink;
}
