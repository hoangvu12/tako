import { takoBodyId, takoLookId, type TakoBodyId, type TakoLookId } from "../../../../packages/shared/tako-looks.ts";
import { TAKO_LOOKS, lookEdge, type WornLookId } from "./looks.ts";
import type { TakoFace, TakoPose } from "./poses.ts";

export const TAKO_VIEWBOX = "-42 -82 84 84";
const CENTRE_Y = -40;
const FLOOR_TO_HEM = -4;

export const TAKO_LINE = "#2a1116";
const BLUSH = "#f6a9bd", MOUTH = "#7c2b3f", TEAR = "#9bd8ff", HALO = "#f3cf8f";
const OUTLINE_WIDTH = 6.4;
const BRIM_LINE_WIDTH = 2.3;
const EAR_RADIUS = 8.6;
const EAR_LIFT_PER_DEGREE = 0.07;
const FACE_FOLLOWS_GAZE = 0.4, PUPIL_FOLLOWS_GAZE = 0.3;
const LOOK_HEAD_TOP = -30, LOOK_HEAD_HALF_WIDTH = 34, LOOK_BODY_HEIGHT = 56;
const SIDE_LOOKS: ReadonlySet<TakoLookId> = new Set(["headphones", "wings"]);

export const SMALL_SLOT_PX = 48;

interface Body { w: number; h: number; ball?: true; faceScale?: number; smallSlotScale?: number }

const BODIES: Record<TakoBodyId, Body> = {
  regular: { w: 30, h: 56 },
  tall: { w: 26, h: 78 },
  squat: { w: 36, h: 40 },
  ball: { w: 31, h: 58, ball: true },
  tiny: { w: 20, h: 36, faceScale: 0.88, smallSlotScale: 1.25 },
  big: { w: 36, h: 68 },
};

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const f = (n: number) => Math.round(n * 100) / 100;
const each = (draw: (side: number) => string) => draw(-1) + draw(1);
const attributeSafe = (css: string) => css.replace(/["<>&]/g, "");

function silhouette({ w, h, ball }: Body, p: TakoPose): string {
  const top = -h;
  const hem = (half: number) => [0, 1, 2, 3].map((i) => `q ${f(-half / 4)} ${f(9 + 0.8 * p.ripple * Math.sin(p.ripplePhase + i * 1.7))} ${f(-half / 2)} 0`).join(" ");
  const ears = (x: number, y: number) => each((side) =>
    `<circle cx="${f(side * x)}" cy="${f(y - EAR_LIFT_PER_DEGREE * clamp(side < 0 ? p.earRaiseL : p.earRaiseR, -55, 30))}" r="${EAR_RADIUS}"/>`);
  if (ball) {
    return `<ellipse cx="0" cy="${f(-h / 2 - 1)}" rx="${w}" ry="${f(h / 2)}"/><path d="M ${f(w * 0.62)} -8 ${hem(w * 0.62)} Z"/>` + ears(w * 0.6, top + 8);
  }
  return `<path d="M ${w} -4 ${hem(w)} C ${-w - 2.5} ${f(top * 0.45)} ${-w + 1.5} ${top + 7} ${-w + 12} ${top + 1} Q 0 ${top + 4.5} ${w - 12} ${top + 1} C ${w - 1.5} ${top + 7} ${w + 2.5} ${f(top * 0.45)} ${w} -4 Z"/>`
    + ears(w - 8.5, top + 4);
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

function face(body: Body, p: TakoPose, look: TakoLookId, line: string): string {
  const { w, h, ball } = body, kind = p.eye;
  const k = body.faceScale ?? clamp(w / 30, 0.78, 1.15);
  const y = -h * (ball ? 0.55 : 0.58), x = (ball ? w * 0.9 : w) * 0.47, cheekEdge = ball ? w * 0.92 : w;
  const gazeX = clamp(p.lookX, -6, 6) * PUPIL_FOLLOWS_GAZE * k, gazeY = clamp(p.lookY, -4, 4) * PUPIL_FOLLOWS_GAZE * k;
  const stroke = (d: string, width: number) => `<path d="${d}" fill="none" style="stroke:${line}" stroke-width="${f(width * k)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const dash = (side: number, outer: number, inner: number) => stroke(`M ${f(side * (x + 4.5 * k))} ${f(y + outer * k)} L ${f(side * (x - 4.5 * k))} ${f(y + inner * k)}`, 4.2);
  const white = (side: number, rx: number, ry: number, px: number, py: number) => {
    const cx = side * x, cy = y - 0.3 * k;
    return `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx * k)}" ry="${f(ry * k)}" fill="#fff" style="stroke:${line}" stroke-width="${f(2.4 * k)}"/>`
      + `<circle cx="${f(cx + clamp(px * k + gazeX, -(rx - 3.2) * k, (rx - 3.2) * k))}" cy="${f(cy + clamp(py * k + gazeY, -(ry - 3.2) * k, (ry - 3.2) * k))}" r="${f(3 * k)}" style="fill:${line}"/>`;
  };
  const soft = (side: number) => dash(side, 1.1, -1.1);
  const eye: Record<TakoFace, (side: number) => string> = {
    content: soft,
    happy: soft,
    asleep: (side) => dash(side, 1.5, 1.5),
    crying: (side) => dash(side, -2.3, 1.6),
    excited: (side) => stroke(`M ${f(side * (x + 3.6 * k))} ${f(y - 4 * k)} L ${f(side * (x - 3.4 * k))} ${f(y)} L ${f(side * (x + 3.6 * k))} ${f(y + 4 * k)}`, 3.8),
    working: (side) => `<ellipse cx="${f(side * x + gazeX)}" cy="${f(y + gazeY)}" rx="${f(3.5 * k)}" ry="${f(4.7 * k)}" style="fill:${line}"/>`,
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
    p.open < 1 ? `<g transform="translate(0 ${f(eyeY)}) scale(1 ${f(clamp(p.open, 0.15, 1))}) translate(0 ${f(-eyeY)})">${inner}</g>` : inner;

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
    drawn = blink(lensY, each(lens)) + bridge + `<g transform="translate(0 ${f(8.7 * k)})">${cat}</g>` + cheeks;
  } else if (look === "moustache") {
    const whiskers = each((side) => `<path d="M 0 ${f(y + 2 * k)} C ${f(side * 4 * k)} ${f(y - 2 * k)} ${f(side * 11 * k)} ${f(y + 0.5 * k)} ${f(side * 13.5 * k)} ${f(y - 2.5 * k)} C ${f(side * 14 * k)} ${f(y + 5 * k)} ${f(side * 6 * k)} ${f(y + 9.5 * k)} 0 ${f(y + 5.5 * k)} Z" style="fill:${line};stroke:${line}" stroke-width="${f(1.6 * k)}" stroke-linejoin="round"/>`);
    drawn = `<g transform="translate(0 ${f(-5.5 * k)})">${blink(y, each(eye[kind]))}</g>` + whiskers + cheeks + tear;
  } else {
    drawn = blink(y, each(eye[kind])) + mouth[kind] + cheeks + tear;
  }
  return `<g transform="translate(${f(p.lookX * FACE_FOLLOWS_GAZE)} ${f(p.lookY * FACE_FOLLOWS_GAZE)})">${drawn}</g>`;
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

function thinkingDots(p: TakoPose, ink: string): string {
  let out = "";
  for (let i = 0; i < 3; i++) {
    const d = Math.min(Math.abs(p.litDot - i), 3 - Math.abs(p.litDot - i)), lit = clamp(1 - d, 0, 1);
    out += `<circle cx="${(i - 1) * 15}" cy="${CENTRE_Y}" r="${f((4.4 + 2.4 * lit) * p.dots)}" style="fill:${ink}" opacity="${f(0.5 + 0.5 * lit)}"/>`;
  }
  return out;
}

export interface TakoPaint {
  ink: string;
  face?: string;
  look?: string | null;
  body?: string | null;
  smallSlot?: boolean;
}

export function takoMarkup(p: TakoPose, paint: TakoPaint): string {
  const ink = attributeSafe(paint.ink), line = attributeSafe(paint.face ?? TAKO_LINE);
  const body = BODIES[takoBodyId(paint.body)], look = takoLookId(paint.look);
  let out = p.dots > 0 ? thinkingDots(p, ink) : "";
  if (p.dots >= 1) return out;
  const grown = paint.smallSlot ? body.smallSlotScale ?? 1 : 1;
  const item = worn(body, look, ink), shapes = item.behind + silhouette(body, p);
  out += `<g transform="translate(${f(p.x)} ${f(p.y + CENTRE_Y)}) scale(${f(1 - p.dots)}) translate(0 ${-CENTRE_Y}) rotate(${f(p.tilt)}) scale(${f(p.scaleX * grown)} ${f(p.scaleY * grown)}) translate(0 ${FLOOR_TO_HEM})">`
    + `<g fill="${TAKO_LINE}" stroke="${TAKO_LINE}" stroke-width="${OUTLINE_WIDTH}" stroke-linejoin="round">${shapes}</g>`
    + `<g style="fill:${ink}">${shapes}</g>${face(body, p, look, line)}${item.front}</g>`;
  return out;
}

const DARK_SURFACE_INK: Record<string, string> = { "#604878": "--tako-plum", "#4744e2": "--tako-indigo" };

export function surfaceInk(ink: string): string {
  const variable = DARK_SURFACE_INK[ink.toLowerCase()];
  return variable ? `var(${variable}, ${ink})` : ink;
}
