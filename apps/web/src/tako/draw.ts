import { TAKO_BODY_IDS, takoBodyId, takoLookId, type TakoBodyId } from "../../../../packages/shared/tako-looks.ts";
import { REST_ZOOM, type TakoFrame } from "./animator.ts";
import type { FaceLook } from "./faces.ts";
import type { TakoKey } from "./puppet/key.ts";
import { drawKey } from "./puppet/paint.ts";
import { REST } from "./puppet/rest.ts";
import { FLOOR, INK, faceLineScale, onBody } from "./puppet/style.ts";

export type TakoPose = Pick<TakoFrame, "degrees" | "move" | "squash" | "squashFrom" | "zoom"> & FaceLook;
export const RESTING: Omit<TakoPose, keyof FaceLook> = { degrees: [0, 0, 0], move: [0, 0], squash: [1, 1], squashFrom: "centre", zoom: REST_ZOOM };

export const TAKO_VIEWBOX = "-42 -82 84 84";
const VIEW_UNITS_PER_DRAWING_PIXEL = 0.75;

export const TAKO_LINE = INK.line;
export const SMALL_SLOT_PX = 48;

const SIDE_ON_WIDTH = 0.6;
const LEGS_ABOVE_FLOOR = 1.5;

const fine = (n: number) => Math.round(n * 1000) / 1000;
const f = (n: number) => Math.round(n * 100) / 100;
const attributeSafe = (css: string) => css.replace(/["<>&]/g, "");

interface Standing { key: TakoKey; halfWidth: number; centre: number }

const STANDING = Object.fromEntries(TAKO_BODY_IDS.map((id) => {
  const key = onBody(REST, id), xs = key.outline.map((p) => p[0]), top = Math.min(...key.outline.map((p) => p[1]));
  return [id, { key, halfWidth: ((Math.max(...xs) - Math.min(...xs)) / 2) * VIEW_UNITS_PER_DRAWING_PIXEL, centre: ((top - FLOOR[1]) / 2) * VIEW_UNITS_PER_DRAWING_PIXEL }];
})) as Record<TakoBodyId, Standing>;

function foreshortened(degrees: number): number {
  let turn = (((((degrees + 180) % 360) + 360) % 360) - 180) * (Math.PI / 180);
  if (Math.cos(turn) < 0) turn -= Math.sign(turn) * Math.PI;
  return 1 - (1 - SIDE_ON_WIDTH) * (1 - Math.cos(turn));
}

const KEPT_DRAWINGS = 256;
const drawings = new Map<string, string>();

export interface TakoPaint {
  ink: string;
  face?: string;
  look?: string | null;
  body?: string | null;
}

export function smallSlotGrowth(body: string | null | undefined): number {
  return takoBodyId(body) === "tiny" ? 1.25 : 1;
}

export function takoMarkup(p: TakoPose, paint: TakoPaint, id: string): string {
  const ink = attributeSafe(paint.ink), faceInk = attributeSafe(paint.face ?? TAKO_LINE);
  const bodyId = takoBodyId(paint.body), look = takoLookId(paint.look), { key, halfWidth, centre } = STANDING[bodyId];
  const asked = [bodyId, look, ink, faceInk, p.face, p.eyesOpen, ...p.eyeGrow, id].join(" ");
  let drawn = drawings.get(asked);
  if (drawn === undefined) {
    drawn = drawKey(key, {
      ink, faceInk, face: p.face, eyesOpen: p.eyesOpen, eyeGrow: p.eyeGrow, faceLines: faceLineScale(bodyId),
      ring: look === "halo", wear: look === "shades" || look === "moustache" ? look : undefined,
    }, id);
    if (drawings.size >= KEPT_DRAWINGS) drawings.clear();
    drawings.set(asked, drawn);
  }
  const zoom = p.zoom / REST_ZOOM, pivot = p.squashFrom === "floor" ? centre * (1 - zoom) : centre;
  return `<g transform="translate(0 ${-LEGS_ABOVE_FLOOR}) translate(${f(p.move[0] * halfWidth * zoom)} ${f(-p.move[1] * halfWidth * zoom + pivot)}) scale(${fine(p.squash[0])} ${fine(p.squash[1])}) translate(0 ${f(centre - pivot)}) scale(${fine(zoom)}) rotate(${f(-p.degrees[2])}) scale(${fine(foreshortened(p.degrees[1]))} ${fine(foreshortened(p.degrees[0]))}) translate(0 ${f(-centre)}) scale(${VIEW_UNITS_PER_DRAWING_PIXEL}) translate(${f(-FLOOR[0])} ${f(-FLOOR[1])})">${drawn}</g>`;
}

const DARK_SURFACE_INK: Record<string, string> = { "#604878": "--tako-plum", "#4744e2": "--tako-indigo" };

export function surfaceInk(ink: string): string {
  const variable = DARK_SURFACE_INK[ink.toLowerCase()];
  return variable ? `var(${variable}, ${ink})` : ink;
}
