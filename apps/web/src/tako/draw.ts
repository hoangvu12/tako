import { takoBodyId, takoLookId, type TakoBodyId, type TakoLookId } from "../../../../packages/shared/tako-looks.ts";
import { TAKO_LOOKS, lookEdge, type WornLookId } from "./looks.ts";
import { REST_ZOOM, type TakoFrame } from "./animator.ts";
import type { FaceLook, TakoFace } from "./faces.ts";

export type TakoPose = Pick<TakoFrame, "degrees" | "move" | "squash" | "squashFrom" | "zoom"> & FaceLook;
export const RESTING: Omit<TakoPose, keyof FaceLook> = { degrees: [0, 0, 0], move: [0, 0], squash: [1, 1], squashFrom: "centre", zoom: REST_ZOOM };

export const TAKO_VIEWBOX = "-42 -82 84 84";
const FLOOR_TO_HEM = -4;

export const TAKO_LINE = "#2a1116";
const BLUSH = "#f6a9bd", MOUTH = "#7c2b3f", TEAR = "#9bd8ff", HALO = "#f3cf8f";
const OUTLINE_WIDTH = 6.4;
const BRIM_LINE_WIDTH = 2.3;
const EAR_RADIUS = 8.6;
const FACE_DEPTH = 0.5, EAR_DEPTH = 0.14, ITEM_DEPTH = 0.06;
const SIDE_ON_WIDTH = 0.6;
const HEM_WAVE = [0, 1, 2, 3].map((i) => 9 + 2 * Math.sin(i * 1.7));
const LOOK_HEAD_TOP = -30, LOOK_HEAD_HALF_WIDTH = 34, LOOK_BODY_HEIGHT = 56;
const SIDE_LOOKS: ReadonlySet<TakoLookId> = new Set(["headphones", "wings"]);

export const SMALL_SLOT_PX = 48;

interface Body { w: number; h: number; ball?: true; faceScale?: number; smallSlotScale?: number; rollScale?: number; mouthDrop?: number; snoreAt: [left: number, bottom: number, scale: number] }

const BODIES: Record<TakoBodyId, Body> = {
  regular: { w: 30, h: 56, snoreAt: [18.5, -65, 1] },
  tall: { w: 26, h: 78, rollScale: 0.6, snoreAt: [29.5, -66, 0.95] },
  squat: { w: 36, h: 40, rollScale: 0.6, snoreAt: [24.5, -49.5, 1] },
  ball: { w: 31, h: 58, ball: true, snoreAt: [15.6, -63.5, 1] },
  tiny: { w: 20, h: 36, faceScale: 0.88, smallSlotScale: 1.25, mouthDrop: 2.6, snoreAt: [9, -42, 0.9] },
  big: { w: 36, h: 68, rollScale: 0.65, snoreAt: [4, -72.5, 0.65] },
};

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const f = (n: number) => Math.round(n * 100) / 100;
const fine = (n: number) => Math.round(n * 1000) / 1000;
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const each = (draw: (side: number) => string) => draw(-1) + draw(1);
const attributeSafe = (css: string) => css.replace(/["<>&]/g, "");

function torso({ w, h, ball }: Body): string {
  const top = -h;
  const hem = (half: number) => HEM_WAVE.map((deep) => `q ${f(-half / 4)} ${f(deep)} ${f(-half / 2)} 0`).join(" ");
  if (ball) return `<ellipse cx="0" cy="${f(-h / 2 - 1)}" rx="${w}" ry="${f(h / 2)}"/><path d="M ${f(w * 0.62)} -8 ${hem(w * 0.62)} Z"/>`;
  return `<path d="M ${w} -4 ${hem(w)} C ${-w - 2.5} ${f(top * 0.45)} ${-w + 1.5} ${top + 7} ${-w + 12} ${top + 1} Q 0 ${top + 4.5} ${w - 12} ${top + 1} C ${w - 1.5} ${top + 7} ${w + 2.5} ${f(top * 0.45)} ${w} -4 Z"/>`;
}

function ears({ w, h, ball }: Body, turn: Turn): string {
  const x = ball ? w * 0.6 : w - 8.5, y = -h + (ball ? 8 : 4);
  const dx = -EAR_DEPTH * w * turn.side, dy = -EAR_DEPTH * w * turn.down;
  return each((side) => `<circle cx="${f(side * x + dx)}" cy="${f(y + dy)}" r="${EAR_RADIUS}"/>`);
}

interface Turn { yaw: number; pitch: number; side: number; down: number; width: number }

function turnOf([pitchDegrees, yawDegrees]: TakoPose["degrees"]): Turn {
  const pitch = radians(pitchDegrees);
  let yaw = radians(((((yawDegrees + 180) % 360) + 360) % 360) - 180);
  if (Math.cos(yaw) < 0) yaw -= Math.sign(yaw) * Math.PI;
  return { yaw, pitch, side: Math.sin(2 * yaw) / 2, down: Math.sin(pitch), width: 1 - (1 - SIDE_ON_WIDTH) * (1 - Math.cos(yaw)) };
}

type Lens = { w: number; h: number; r: number; drop: number; turn: number };
const CALM_LENS: Lens = { w: 16.4, h: 11.5, r: 4.5, drop: 0, turn: 0 };
const LENS: Record<Exclude<TakoFace, "happy">, Lens> = {
  content: CALM_LENS,
  working: CALM_LENS,
  peek: CALM_LENS,
  crying: { ...CALM_LENS, drop: 1.3, turn: 14 },
  sideEye: { ...CALM_LENS, drop: 1.3, turn: -14 },
  asleep: { w: 16.4, h: 5.7, r: 2.85, drop: 1.3, turn: 0 },
  excited: { w: 15.6, h: 15.6, r: 7.8, drop: 0, turn: 0 },
};

function face(body: Body, p: TakoPose, turn: Turn, look: TakoLookId, line: string): string {
  const { w, h, ball } = body, kind = p.face;
  const k = body.faceScale ?? clamp(w / 30, 0.78, 1.15);
  const y = -h * (ball ? 0.55 : 0.58), x = (ball ? w * 0.9 : w) * 0.47, cheekEdge = ball ? w * 0.92 : w;
  const stroke = (d: string, width: number) => `<path d="${d}" fill="none" style="stroke:${line}" stroke-width="${f(width * k)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const dash = (side: number, outer: number, inner: number) => stroke(`M ${f(side * (x + 4.5 * k))} ${f(y + outer * k)} L ${f(side * (x - 4.5 * k))} ${f(y + inner * k)}`, 4.2);
  const white = (side: number, rx: number, ry: number, px: number, py: number) => {
    const cx = side * x, cy = y - 0.3 * k;
    return `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx * k)}" ry="${f(ry * k)}" fill="#fff" style="stroke:${line}" stroke-width="${f(2.4 * k)}"/>`
      + `<circle cx="${f(cx + px * k)}" cy="${f(cy + py * k)}" r="${f(3 * k)}" style="fill:${line}"/>`;
  };
  const soft = (side: number) => dash(side, 1.1, -1.1);
  const eye: Record<TakoFace, (side: number) => string> = {
    content: soft,
    happy: soft,
    asleep: (side) => dash(side, 1.5, 1.5),
    crying: (side) => dash(side, -2.3, 1.6),
    excited: (side) => stroke(`M ${f(side * (x + 3.6 * k))} ${f(y - 4 * k)} L ${f(side * (x - 3.4 * k))} ${f(y)} L ${f(side * (x + 3.6 * k))} ${f(y + 4 * k)}`, 3.8),
    working: (side) => {
      const grow = p.eyeGrow[side < 0 ? 0 : 1];
      return `<ellipse cx="${f(side * x)}" cy="${f(y)}" rx="${f(3.5 * k * grow)}" ry="${f(4.7 * k * grow)}" style="fill:${line}"/>`;
    },
    sideEye: (side) => white(side, 6.6, 5, 2.6, 0.4),
    peek: (side) => (side < 0 ? soft(side) : white(side, 6.2, 5, -2.2, 0.4)),
  };
  const cat = stroke(`M ${f(-5 * k)} ${f(y + 0.3 * k)} Q ${f(-2.5 * k)} ${f(y + 4.8 * k)} 0 ${f(y + 0.3 * k)} Q ${f(2.5 * k)} ${f(y + 4.8 * k)} ${f(5 * k)} ${f(y + 0.3 * k)}`, 3.6);
  const shortLine = (drop: number) => stroke(`M ${f(-2.4 * k)} ${f(y + drop * k)} L ${f(2.4 * k)} ${f(y + drop * k)}`, 3.2);
  const openMouth = (half: number, deep: number, fang: boolean) => {
    const my = y + 0.4 * k, low = f(my + deep * k);
    return `<path d="M ${f(-half * k)} ${f(my)} L ${f(half * k)} ${f(my)} Q ${f(half * k)} ${low} 0 ${low} Q ${f(-half * k)} ${low} ${f(-half * k)} ${f(my)} Z" fill="${MOUTH}" style="stroke:${line}" stroke-width="${f(2.8 * k)}" stroke-linejoin="round"/>`
      + `<ellipse cx="0" cy="${f(my + (deep - 2.2) * k)}" rx="${f(half * 0.55 * k)}" ry="${f(1.9 * k)}" fill="${BLUSH}"/>`
      + (fang ? `<path d="M ${f(1.6 * k)} ${f(my + 0.9 * k)} L ${f(5.6 * k)} ${f(my + 0.9 * k)} L ${f(3.6 * k)} ${f(my + 4.6 * k)} Z" fill="#fff"/>` : "");
  };
  const mouth: Record<TakoFace, string> = {
    content: cat,
    peek: cat,
    working: cat,
    happy: openMouth(8, 8.6, true),
    excited: openMouth(4.6, 6, false),
    asleep: shortLine(4),
    sideEye: shortLine(5.6),
    crying: stroke(`M ${f(-5.2 * k)} ${f(y + 4 * k)} Q ${f(-2.6 * k)} ${f(y + 0.6 * k)} 0 ${f(y + 4 * k)} Q ${f(2.6 * k)} ${f(y + 7.4 * k)} ${f(5.2 * k)} ${f(y + 4 * k)}`, 3.4),
  };
  const tear = kind !== "crying" ? "" : `<path d="M ${f(-x)} ${f(y + 2.6 * k)} Q ${f(-x + 5.6 * k)} ${f(y + 10.8 * k)} ${f(-x)} ${f(y + 14 * k)} Q ${f(-x - 5.6 * k)} ${f(y + 10.8 * k)} ${f(-x)} ${f(y + 2.6 * k)} Z" fill="${TEAR}" style="stroke:${line}" stroke-width="${f(1.8 * k)}" stroke-linejoin="round"/>`;
  const cheeks = each((side) => [5.5, 11].map((inset) => {
    const cx = f(side * (cheekEdge - inset * k)), cy = f(y + 6.5 * k);
    return `<ellipse cx="${cx}" cy="${cy}" rx="${f(2.2 * k)}" ry="${f(3.4 * k)}" fill="${BLUSH}" transform="rotate(${side * 10} ${cx} ${cy})"/>`;
  }).join(""));
  const blink = (eyeY: number, inner: string) =>
    p.eyesOpen < 1 ? `<g transform="translate(0 ${f(eyeY)}) scale(1 ${f(clamp(p.eyesOpen, 0.15, 1))}) translate(0 ${f(-eyeY)})">${inner}</g>` : inner;

  let drawn: string;
  if (look === "shades") {
    const lensY = y - 0.25 * k;
    const lens = (side: number) => {
      const cx = side * x;
      if (kind === "happy") {
        return `<path d="M ${f(cx - 8.2 * k)} ${f(lensY + 5.2 * k)} Q ${f(cx)} ${f(lensY - 12.6 * k)} ${f(cx + 8.2 * k)} ${f(lensY + 5.2 * k)} Q ${f(cx)} ${f(lensY - 1.7 * k)} ${f(cx - 8.2 * k)} ${f(lensY + 5.2 * k)} Z" style="fill:${line};stroke:${line}" stroke-width="${f(1.7 * k)}" stroke-linejoin="round"/>`;
      }
      const o = LENS[kind], cy = lensY + o.drop * k;
      return `<rect x="${f(cx - (o.w / 2) * k)}" y="${f(cy - (o.h / 2) * k)}" width="${f(o.w * k)}" height="${f(o.h * k)}" rx="${f(o.r * k)}" style="fill:${line}"${o.turn ? ` transform="rotate(${side * o.turn} ${f(cx)} ${f(cy)})"` : ""}/>`;
    };
    const bridge = `<rect x="${f(-x + 6 * k)}" y="${f(y - 4.5 * k)}" width="${f(2 * x - 12 * k)}" height="${f(3.4 * k)}" style="fill:${line}"/>`;
    drawn = tear + blink(lensY, each(lens)) + bridge + `<g transform="translate(0 ${f(8.7 * k)})">${mouth[kind]}</g>` + cheeks;
  } else if (look === "moustache") {
    const whiskers = each((side) => `<path d="M 0 ${f(y + 2 * k)} C ${f(side * 4 * k)} ${f(y - 2 * k)} ${f(side * 11 * k)} ${f(y + 0.5 * k)} ${f(side * 13.5 * k)} ${f(y - 2.5 * k)} C ${f(side * 14 * k)} ${f(y + 5 * k)} ${f(side * 6 * k)} ${f(y + 9.5 * k)} 0 ${f(y + 5.5 * k)} Z" style="fill:${line};stroke:${line}" stroke-width="${f(1.6 * k)}" stroke-linejoin="round"/>`);
    drawn = `<g transform="translate(0 ${f(-7 * k)})">${blink(y, each(eye[kind]))}</g><g transform="translate(0 ${f(3 * k)})">${whiskers}</g>` + cheeks + tear;
  } else {
    const lowered = body.mouthDrop ? `<g transform="translate(0 ${f(body.mouthDrop * k)})">${mouth[kind]}</g>` : mouth[kind];
    drawn = blink(y, each(eye[kind])) + lowered + cheeks + tear;
  }
  const centre = -h / 2, deep = FACE_DEPTH * Math.min(w, h / 2);
  const slide = `matrix(${fine(Math.cos(turn.yaw))} ${fine(-Math.sin(turn.yaw) * Math.sin(turn.pitch))} 0 ${fine(Math.cos(turn.pitch))} ${f(FACE_DEPTH * w * Math.sin(turn.yaw))} ${f(deep * Math.cos(turn.yaw) * Math.sin(turn.pitch))})`;
  return `<g transform="translate(0 ${centre}) ${slide} translate(0 ${-centre})">${drawn}</g>`;
}

function worn({ w, h, ball }: Body, look: TakoLookId, ink: string): { behind: string; front: string } {
  if (look === "bunny-ears") {
    return { behind: each((side) => `<ellipse cx="${side * 8}" cy="${-h - 14}" rx="5.5" ry="16" transform="rotate(${side * 9} ${side * 8} ${-h})"/>`), front: "" };
  }
  if (look === "halo") {
    const arc = `M -14 ${-h - 9} Q 0 ${-h - 21} 14 ${-h - 9}`;
    return { behind: "", front: `<path d="${arc}" fill="none" stroke="${TAKO_LINE}" stroke-width="9.5" stroke-linecap="round"/><path d="${arc}" fill="none" stroke="${HALO}" stroke-width="5" stroke-linecap="round"/>` };
  }
  if (!Object.hasOwn(TAKO_LOOKS, look) || look === "plain") return { behind: "", front: "" };
  const id = look as WornLookId, item = TAKO_LOOKS[id];
  const fit = clamp((ball ? w * 0.9 : w) / 30, 0.7, 1.15);
  const scale = SIDE_LOOKS.has(look) ? `${f((w + 4) / LOOK_HEAD_HALF_WIDTH)} ${f(Math.min(1, h / LOOK_BODY_HEIGHT))}` : `${f(fit)}`;
  const grow = OUTLINE_WIDTH / fit;
  const brim = item.brim ? `<path d="${item.brim}" fill="none" stroke="${TAKO_LINE}" stroke-width="${BRIM_LINE_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>` : "";
  return { behind: "", front: `<g transform="translate(0 ${-h}) scale(${scale}) translate(0 ${-LOOK_HEAD_TOP})">`
    + `<g fill="${TAKO_LINE}" stroke="${TAKO_LINE}" stroke-linejoin="round" stroke-linecap="round">${lookEdge(id, f(grow))}</g>`
    + `<g style="fill:${ink};stroke:${ink}" stroke-width="0">${item.ink}</g>${brim}</g>` };
}

const SNORE = "M 0 -4.5 L 4.5 -4.5 L 0 0 L 4.5 0 M 5 -13 L 12 -13 L 5 -6 L 12 -6";

function snore({ snoreAt: [left, bottom, scale] }: Body, ink: string): string {
  const place = `translate(${left} ${bottom}) scale(${scale})`;
  return `<path d="${SNORE}" transform="${place}" fill="none" stroke="${TAKO_LINE}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<path d="${SNORE}" transform="${place}" fill="none" style="stroke:${ink}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
}

export interface TakoPaint {
  ink: string;
  face?: string;
  look?: string | null;
  body?: string | null;
}

export function smallSlotGrowth(body: string | null | undefined): number {
  return BODIES[takoBodyId(body)].smallSlotScale ?? 1;
}

export function takoMarkup(p: TakoPose, paint: TakoPaint, id: string): string {
  const ink = attributeSafe(paint.ink), line = attributeSafe(paint.face ?? TAKO_LINE);
  const bodyId = takoBodyId(paint.body), body = BODIES[bodyId], look = takoLookId(paint.look);
  const turn = turnOf(p.degrees), item = worn(body, look, ink);
  const centre = FLOOR_TO_HEM - body.h / 2, zoom = p.zoom / REST_ZOOM;
  const pivot = p.squashFrom === "floor" ? centre * (1 - zoom) : centre;
  const shapes = item.behind + torso(body) + ears(body, turn), clip = `${id}-face`;
  const front = item.front && `<g transform="translate(${f(-ITEM_DEPTH * body.w * turn.side)} 0)">${item.front}</g>`;
  return `<g transform="translate(${f(p.move[0] * body.w * zoom)} ${f(-p.move[1] * body.w * zoom + pivot)}) scale(${fine(p.squash[0])} ${fine(p.squash[1])}) translate(0 ${f(centre - pivot)}) scale(${fine(zoom)}) rotate(${f(-p.degrees[2] * (body.rollScale ?? 1))}) scale(${fine(turn.width)} 1) translate(0 ${f(FLOOR_TO_HEM - centre)})">`
    + `<clipPath id="${clip}">${torso(body)}</clipPath>`
    + `<g fill="${TAKO_LINE}" stroke="${TAKO_LINE}" stroke-width="${OUTLINE_WIDTH}" stroke-linejoin="round">${shapes}</g>`
    + `<g style="fill:${ink}">${shapes}</g><g clip-path="url(#${clip})">${face(body, p, turn, look, line)}</g>${front}${p.face === "asleep" ? snore(body, ink) : ""}</g>`;
}

const DARK_SURFACE_INK: Record<string, string> = { "#604878": "--tako-plum", "#4744e2": "--tako-indigo" };

export function surfaceInk(ink: string): string {
  const variable = DARK_SURFACE_INK[ink.toLowerCase()];
  return variable ? `var(${variable}, ${ink})` : ink;
}
