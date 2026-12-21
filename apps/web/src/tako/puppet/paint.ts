import type { TakoFace } from "../faces.ts";
import { faceMarkup, type FacePaint, type FaceWear } from "./face.ts";
import { HEM_LINE, centroid, hemWave, openingArea, type HemWave } from "./hem.ts";
import type { Point, TakoKey } from "./key.ts";
import { placements } from "./places.ts";
import { BLUSH, EYE_WIDTH, INK, RING_GOLD, RING_LINE, STROKE, mixInk } from "./style.ts";

/** How one bot's tako is painted. */
export interface PuppetPaint {
  /** The body's colour: any CSS colour. */
  ink: string;
  /** The face's line colour. */
  faceInk: string;
  face: TakoFace;
  ring: boolean;
  wear?: FaceWear;
  /** How much finer the face's lines are drawn (a small body), 1 as drawn. */
  faceLines: number;
  eyesOpen: number;
  eyeGrow: readonly [number, number];
}

/**
 * A look's own parts, drawn in the key's frame pixels (`placements` carries face-unit parts onto the key).
 * - behind: behind the body;
 * - clipped: inside the body's outline, under the face;
 * - face: drawn in place of the face (still clipped to the body and hidden with it);
 * - over: over the body and face;
 * - cover: the body wrapped in another colour, the face showing through an elliptical opening [cx, cy, rx, ry] in face units.
 */
export interface PuppetParts {
  behind?: string;
  clipped?: string;
  face?: string;
  over?: string;
  cover?: { colour: string; opening: readonly [cx: number, cy: number, rx: number, ry: number] };
}

/** How the face of a tako painted so is drawn. */
export const facePaint = (paint: PuppetPaint): FacePaint => ({
  face: paint.face, wear: paint.wear, line: paint.faceInk, eyesOpen: paint.eyesOpen, eyeGrow: paint.eyeGrow,
  eyeWidth: EYE_WIDTH * paint.faceLines, blush: { rx: BLUSH.rx * paint.faceLines, ry: BLUSH.ry * paint.faceLines },
});

const f = (v: number) => v.toFixed(2);
const op = (v: number) => Math.max(0, Math.min(1, v));

function smoothPath(pts: readonly Point[]): string {
  const n = pts.length, mid = (a: Point, b: Point) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  const s = mid(pts[n - 1]!, pts[0]!);
  let d = `M ${f(s[0])} ${f(s[1])}`;
  for (let i = 0; i < n; i += 1) { const m = mid(pts[i]!, pts[(i + 1) % n]!); d += ` Q ${f(pts[i]![0])} ${f(pts[i]![1])} ${f(m[0])} ${f(m[1])}`; }
  return d + " Z";
}

function openPath(pts: readonly Point[]): string {
  let d = `M ${f(pts[0]![0])} ${f(pts[0]![1])}`;
  for (let i = 1; i < pts.length - 1; i += 1) { const m = [(pts[i]![0] + pts[i + 1]![0]) / 2, (pts[i]![1] + pts[i + 1]![1]) / 2] as const; d += ` Q ${f(pts[i]![0])} ${f(pts[i]![1])} ${f(m[0])} ${f(m[1])}`; }
  return d + ` L ${f(pts.at(-1)![0])} ${f(pts.at(-1)![1])}`;
}

const lengthOf = (pts: readonly Point[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i]![0], p[1] - pts[i]![1]), 0);

function hemMarkup(wave: HemWave, ink: string) {
  const { show, back, hem } = wave;
  if (!show) return { behind: "", over: "" };
  const behind = `<path d="${smoothPath(back)}" fill="${INK.line}"/>`;
  const width = 2 * show * (STROKE / 2 - HEM_LINE), TAPER = 6, pts = hem.map((i) => wave.outline[i]!);
  const seg = (from: number, to: number, w: number) => `<path d="${openPath(pts.slice(from, to + 1))}" fill="none" style="stroke:${ink}" stroke-width="${f(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  let over = seg(TAPER, pts.length - 1 - TAPER, width);
  for (let k = 0; k < TAPER; k += 1) over += seg(k, k + 1, (width * k) / TAPER) + seg(pts.length - 2 - k, pts.length - 1 - k, (width * k) / TAPER);
  return { behind, over };
}

function linesMarkup(key: TakoKey) {
  return key.lines.filter((l) => l.on > 0.02 && lengthOf(l.points) > 3).map((l) => {
    const width = (STROKE / 2) * Math.min(1, lengthOf(l.points) / 8);
    return `<path d="${openPath(l.points)}" fill="none" stroke="${INK.line}" stroke-width="${width.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"${l.on < 0.98 ? ` opacity="${l.on.toFixed(2)}"` : ""}/>`;
  }).join("");
}

function handsMarkup(key: TakoKey, ink: string) {
  const c = centroid(key.outline), line = STROKE / 2;
  let behind = "", front = "";
  for (const h of key.hands) {
    const { root: R, tip: T } = h, r = Math.max(0, h.r);
    if (r === 0) continue;
    const len = Math.hypot(T[0] - R[0], T[1] - R[1]), d: Point = len > 1e-6 ? [(T[0] - R[0]) / len, (T[1] - R[1]) / len] : [0, -1];
    let n: Point = [-d[1], d[0]];
    if (n[0] * (c[0] - (R[0] + T[0]) / 2) + n[1] * (c[1] - (R[1] + T[1]) / 2) < 0) n = [-n[0], -n[1]];
    const axis = `M ${f(R[0])} ${f(R[1])} L ${f(T[0])} ${f(T[1])}`;
    behind += `<path d="${axis}" stroke="${INK.line}" stroke-width="${f(2 * r + STROKE)}" stroke-linecap="round" fill="none"/>`;
    front += `<path d="${axis}" style="stroke:${ink}" stroke-width="${f(2 * r + 0.6)}" stroke-linecap="round" fill="none"/>`;
    const grow = Math.min(1, r / 3), raised = Math.max(0, Math.min(1, (-d[1] - 0.2) / 0.4)), rl = r + line / 2, back = len * (0.05 + 0.8 * raised);
    const at = (a: number, b: number): Point => [T[0] + rl * (Math.cos(a) * n[0] + Math.sin(a) * d[0]) - b * d[0], T[1] + rl * (Math.cos(a) * n[1] + Math.sin(a) * d[1]) - b * d[1]];
    if (grow <= 0.02) continue;
    const pts = [at(0, back), ...Array.from({ length: 25 }, (_, j) => at((Math.PI * j) / 24, 0)), at(Math.PI, back)];
    front += `<path d="M ${pts.map((p) => `${f(p[0])} ${f(p[1])}`).join(" L ")}" fill="none" stroke="${INK.line}" stroke-width="${f(line * grow)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    const sp = [T[0] - 0.3 * r * n[0] + 0.15 * r * d[0], T[1] - 0.3 * r * n[1] + 0.15 * r * d[1]] as const, ang = (Math.atan2(d[1], d[0]) * 180) / Math.PI;
    front += `<ellipse cx="${f(sp[0])}" cy="${f(sp[1])}" rx="${f(0.42 * r * grow)}" ry="${f(0.26 * r * grow)}" style="fill:${mixInk(ink, "#ffffff", 0.32)}" transform="rotate(${f(ang)} ${f(sp[0])} ${f(sp[1])})"/>`;
  }
  return { behind, front };
}

function snoreMarkup(key: TakoKey, ink: string) {
  const xs = key.outline.map((p) => p[0]), ys = key.outline.map((p) => p[1]);
  const [x, y] = key.outline.reduce((best, p) => (p[0] - p[1] > best[0] - best[1] ? p : best)), k = Math.sqrt(((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))) / 7564);
  const place = `translate(${(x + 1 * k).toFixed(2)} ${(y - 2 * k).toFixed(2)}) scale(${k.toFixed(3)})`, d = "M 0 -4.5 L 4.5 -4.5 L 0 0 L 4.5 0 M 5 -13 L 12 -13 L 5 -6 L 12 -6";
  return `<path d="${d}" transform="${place}" fill="none" stroke="${INK.line}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<path d="${d}" transform="${place}" fill="none" style="stroke:${ink}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function ringMarkup(key: TakoKey) {
  const pts = Array.from({ length: 48 }, (_, i): Point => { const a = (i / 48) * 2 * Math.PI; return [key.ring.c[0] + key.ring.M[0] * Math.cos(a) + key.ring.M[1] * Math.sin(a), key.ring.c[1] + key.ring.M[2] * Math.cos(a) + key.ring.M[3] * Math.sin(a)]; });
  const d = smoothPath(pts), front = op((key.ringFront - 0.3) / 0.4);
  const ring = (extra: string) => `<g${extra}><path d="${d}" fill="none" stroke="${INK.line}" stroke-width="${RING_LINE}"/><path d="${d}" fill="none" stroke="${INK.gold}" stroke-width="${RING_GOLD}"/></g>`;
  return { behind: ring(""), over: front > 0.01 ? ring(front < 0.99 ? ` opacity="${front.toFixed(2)}"` : "") : "" };
}

const COVER_LIFT = 17;
const COVER_LIFT_TAPER = 8;

/** The outline a cover is drawn on: the body's, its hem raised so the legs show under the cover. */
function coverOutline(wave: HemWave, key: TakoKey): Point[] {
  const ul = Math.hypot(...key.up) || 1, up = [key.up[0] / ul, key.up[1] / ul] as const, m = wave.hem.length, outline = wave.outline.slice();
  wave.hem.forEach((i, j) => {
    const lift = COVER_LIFT * wave.show * Math.min(1, Math.min(j, m - 1 - j) / COVER_LIFT_TAPER), p = outline[i]!;
    outline[i] = [p[0] + up[0] * lift, p[1] + up[1] * lift];
  });
  return outline;
}

function coverMarkup(body: string, cover: NonNullable<PuppetParts["cover"]>, faceFrame: string, id: string) {
  const rim = 2 * (STROKE / 2 + 3), rimLine = rim + 5.2, [cx, cy, rx, ry] = cover.opening, hole = `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"`;
  const outline = (fill: string) => `<path d="${body}" fill="${fill}" stroke="${INK.line}" stroke-width="${f(rimLine)}" stroke-linejoin="round"/><path d="${body}" fill="${fill === "none" ? "none" : cover.colour}" stroke="${cover.colour}" stroke-width="${f(rim)}" stroke-linejoin="round"/>`;
  return {
    behind: outline("none"),
    over: `<mask id="${id}m" maskUnits="userSpaceOnUse" x="-200" y="-300" width="600" height="700"><rect x="-200" y="-300" width="600" height="700" fill="#fff"/>${hole} fill="#000" transform="${faceFrame}"/></mask>`
      + `<g mask="url(#${id}m)">${outline(INK.line)}</g><clipPath id="${id}o">${hole} transform="${faceFrame}"/></clipPath>`,
    edge: `<g transform="${faceFrame}">${hole} fill="none" stroke="${INK.line}" stroke-width="2.2"/></g>`,
  };
}

/**
 * A key drawn as SVG markup in its frame pixels: the back legs, hands, ring, body, hem wave, inner lines, shine, face and hem opening,
 * plus a look's own parts. `id` makes the clip ids unique on the page.
 */
export function drawKey(key: TakoKey, paint: PuppetPaint, id: string, parts: PuppetParts = {}): string {
  const { ink } = paint, kInk = mixInk(ink, "#ffffff", 0.32);
  const wave = hemWave(key, STROKE), legs = hemMarkup(wave, ink);
  const body = smoothPath(wave.outline);
  const ring = paint.ring ? ringMarkup(key) : { behind: "", over: "" };
  const faceShown = key.faceOn > 1e-6;
  const face = !faceShown ? "" : parts.face ?? faceMarkup(key.face, facePaint(paint));
  const shine = key.shineOn > 0.02 ? `<ellipse cx="${key.shine[0].toFixed(2)}" cy="${key.shine[1].toFixed(2)}" rx="${key.shine[2].toFixed(2)}" ry="${key.shine[3].toFixed(2)}" style="fill:${kInk}" opacity="${op(key.shineOn).toFixed(2)}" transform="rotate(-25 ${key.shine[0].toFixed(2)} ${key.shine[1].toFixed(2)})"/>` : "";
  const openArea = openingArea(key);
  const opening = openArea > 4 ? `<path d="${smoothPath(key.inner)}" style="fill:${mixInk(ink, "#1a0a10", 0.3)}" stroke="${INK.line}" stroke-width="${(STROKE * 0.55).toFixed(2)}" stroke-linejoin="round" opacity="${op(openArea / 60).toFixed(2)}"/>` : "";
  const hands = handsMarkup(key, ink);
  const cover = parts.cover ? coverMarkup(smoothPath(coverOutline(wave, key)), parts.cover, placements(key).face, id) : null;
  const inside = (markup: string) => `<g clip-path="url(#${id}c)">${markup}</g>`;
  const onBody = cover
    ? inside(`${linesMarkup(key)}${shine}${opening}`) + cover.over + inside(`${parts.clipped ?? ""}${face && `<g clip-path="url(#${id}o)">${face}</g>${cover.edge}`}`)
    : inside(`${linesMarkup(key)}${shine}${parts.clipped ?? ""}${face}${opening}`);
  return `<g><clipPath id="${id}c"><path d="${body}"/></clipPath>`
    + (parts.behind ?? "") + (cover?.behind ?? "") + hands.behind + ring.behind + legs.behind
    + `<path d="${body}" fill="${INK.line}" stroke="${INK.line}" stroke-width="${STROKE}" stroke-linejoin="round"/>`
    + `<path d="${body}" style="fill:${ink};stroke:${ink}" stroke-width="0.6" stroke-linejoin="round"/>` + legs.over + hands.front
    + onBody + ring.over + (parts.over ?? "") + (paint.face === "asleep" && key.faceOn > 0.5 ? snoreMarkup(key, ink) : "") + "</g>";
}
