import { takoBodyId, takoLookId } from "../../../../packages/shared/tako-looks.ts";
import type { TakoFrame } from "./animator.ts";
import type { FaceLook, TakoFace } from "./faces.ts";
import type { Point } from "./puppet/key.ts";
import { REST } from "./puppet/rest.ts";
import { FLOOR, INK } from "./puppet/style.ts";
import { drawTako, blinkShows, type TakoDress } from "./puppet/tako.ts";

export const TAKO_VIEW = { left: -42, top: -82, size: 84 } as const;
export const TAKO_VIEWBOX = `${TAKO_VIEW.left} ${TAKO_VIEW.top} ${TAKO_VIEW.size} ${TAKO_VIEW.size}`;
const VIEW_PER_PIXEL = 0.75;
const LIFT = 1.5;
const PLACED = `translate(0 ${-LIFT}) scale(${VIEW_PER_PIXEL}) translate(${-FLOOR[0]} ${-FLOOR[1]})`;

export const framePixelToView = (framePixel: Point): Point => [VIEW_PER_PIXEL * (framePixel[0] - FLOOR[0]), VIEW_PER_PIXEL * (framePixel[1] - FLOOR[1]) - LIFT];

export const TAKO_LINE = INK.line;
export const SMALL_SLOT_PX = 48;

const attributeSafe = (css: string) => css.replace(/["<>&]/g, "");

const KEPT_DRAWINGS = 256;
const steadyStandingDrawings = new Map<string, string>();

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

const standingDrawing = (dress: TakoDress, face: FaceLook, id: string) => `<g transform="${PLACED}">${drawTako(REST, dress, face, id)}</g>`;

function keptSteadyStandingDrawing(dress: TakoDress, face: TakoFace, id: string): string {
  const asked = [dress.body, dress.look, dress.ink, dress.faceInk, face, id].join(" ");
  let kept = steadyStandingDrawings.get(asked);
  if (kept === undefined) {
    kept = standingDrawing(dress, { face, eyesOpen: 1 }, id);
    if (steadyStandingDrawings.size >= KEPT_DRAWINGS) steadyStandingDrawings.clear();
    steadyStandingDrawings.set(asked, kept);
  }
  return kept;
}

/** One frame of a bot's tako as SVG markup in TAKO_VIEWBOX, moved by `shift` view units. */
export function takoMarkup({ key, face, around }: TakoFrame, paint: TakoPaint, id: string, shift: Point = [0, 0]): string {
  const dress = dressOf(paint);
  if (key !== REST) return `<g transform="translate(${shift[0].toFixed(2)} ${shift[1].toFixed(2)}) ${PLACED}">${drawTako(key, dress, face, id)}${around?.(dress.body) ?? ""}</g>`;
  const steady = face.eyesOpen >= 1 || !blinkShows(dress.look, face.face);
  return steady ? keptSteadyStandingDrawing(dress, face.face, id) : standingDrawing(dress, face, id);
}

const DARK_SURFACE_INK: Record<string, string> = { "#604878": "--tako-plum", "#4744e2": "--tako-indigo" };

export function surfaceInk(ink: string): string {
  const variable = DARK_SURFACE_INK[ink.toLowerCase()];
  return variable ? `var(${variable}, ${ink})` : ink;
}
