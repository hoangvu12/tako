import type { TakoFace } from "../faces.ts";
import type { FaceMarks, Point } from "./key.ts";
import { INK } from "./style.ts";

/** The two looks worn on the face. */
export type FaceWear = "shades" | "moustache";

export interface FacePaint {
  face: TakoFace;
  wear?: FaceWear;
  /** The colour of the face's lines. */
  line: string;
  eyeWidth: number;
  blush: { rx: number; ry: number };
  /** How open open eyes are, 0..1 (a blink); eyes drawn as dashes are already shut. */
  eyesOpen: number;
  /** How much larger each working eye is drawn, left then right. */
  eyeGrow: readonly [number, number];
  /** Drawn in place of the face's own mouth ("" for none). */
  mouth?: string;
}

const f = (v: number) => v.toFixed(2);
export const SHUT_LIMIT = 0.15;

/**
 * The face drawn on a key's face marks. The calm face is dash eyes, a cat mouth and blush; the others are drawn about each eye's middle
 * and the mouth point, turned with the face and sized by the mouth's width. Shades are two lenses that never change with the mouth
 * lower; a moustache raises the eyes and draws whiskers for a mouth.
 */
export function faceMarkup(F: FaceMarks, look: FacePaint): string {
  const eye = look.eyeWidth, line = look.line, kind = look.face;
  const [l, r] = F.eyes as [[Point, Point], [Point, Point]], angle = (Math.atan2(r[0][1] + r[1][1] - l[0][1] - l[1][1], r[0][0] + r[1][0] - l[0][0] - l[1][0]) * 180) / Math.PI;
  const dash = ([a, b]: [Point, Point]) => `<path d="M ${f(a[0])} ${f(a[1])} L ${f(b[0])} ${f(b[1])}" fill="none" stroke="${line}" stroke-width="${f(eye)}" stroke-linecap="round"/>`;
  const eyes = F.eyes.map(dash).join("");
  const m = Math.max(0.2, F.mouthWidth / (10 + 3.6 * 0.86));
  const mouth = `<g transform="translate(${f(F.mouth[0])} ${f(F.mouth[1])}) rotate(${f(angle)}) scale(${m.toFixed(3)})"><path d="M -5 -1.1 Q -2.5 3.4 0 -1.1 Q 2.5 3.4 5 -1.1" fill="none" stroke="${line}" stroke-width="${f((eye * 0.86) / m)}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  const blush = F.blush.map(([x, y], i) => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(look.blush.rx)}" ry="${f(look.blush.ry)}" fill="${INK.blush}" transform="rotate(${(i ? 10 : -10) + angle} ${f(x)} ${f(y)})"/>`).join("");
  if (kind === "content" && !look.wear) return `<g>${blush}${eyes}${mouth}</g>`;
  const cos = Math.cos((angle * Math.PI) / 180), sin = Math.sin((angle * Math.PI) / 180), wide = (app: number) => f(((app / 4.2) * eye) / m);
  const at = (p: Point, inner: string) => `<g transform="translate(${f(p[0])} ${f(p[1])}) rotate(${f(angle)}) scale(${m.toFixed(3)})">${inner}</g>`;
  const stroke = (d: string, app: number) => `<path d="${d}" fill="none" stroke="${line}" stroke-width="${wide(app)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const opened = (inner: string) => (look.eyesOpen < 1 ? `<g transform="scale(1 ${f(Math.max(SHUT_LIMIT, look.eyesOpen))})">${inner}</g>` : inner);
  const white = (rx: number, ry: number, px: number) => opened(`<ellipse cx="0" cy="-0.3" rx="${rx}" ry="${ry}" fill="#fff" stroke="${line}" stroke-width="${wide(2.4)}"/><circle cx="${px}" cy="0.1" r="3" fill="${line}"/>`);
  const eyeOf = (i: number) => {
    const [a, b] = F.eyes[i]!, c: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], side = i ? 1 : -1, grow = look.eyeGrow[i ? 1 : 0];
    const own = (p: Point) => [((p[0] - c[0]) * cos + (p[1] - c[1]) * sin) / m, (-(p[0] - c[0]) * sin + (p[1] - c[1]) * cos) / m] as const, [la, lb] = [own(a), own(b)];
    if (kind === "content" || kind === "happy" || (kind === "peek" && i === 0)) return dash([a, b]);
    if (kind === "asleep") return at(c, stroke(`M ${f(la[0])} 1.5 L ${f(lb[0])} 1.5`, 4.2));
    if (kind === "crying") return at(c, stroke(`M ${f(la[0] * 0.8)} ${f(-la[1] * 0.45)} L ${f(lb[0] * 0.8)} ${f(-lb[1] * 0.45)}`, 4.2));
    if (kind === "excited") return at(c, stroke(`M ${side * 3.6} -4 L ${side * -3.4} 0 L ${side * 3.6} 4`, 3.8));
    if (kind === "working") return at(c, opened(`<ellipse cx="0" cy="0" rx="${3.5 * grow}" ry="${4.7 * grow}" fill="${line}"/>`));
    return at(c, kind === "sideEye" ? white(6.6, 5, 2.6) : white(6.2, 5, -2.2));
  };
  const open = (half: number, deep: number, fang: boolean) => `<path d="M ${-half} 0.2 L ${half} 0.2 Q ${half} ${f(deep + 0.2)} 0 ${f(deep + 0.2)} Q ${-half} ${f(deep + 0.2)} ${-half} 0.2 Z" fill="${INK.mouth}" stroke="${line}" stroke-width="${wide(2.8)}" stroke-linejoin="round"/>`
    + `<ellipse cx="0" cy="${f(deep - 1.7)}" rx="${f(half * 0.55)}" ry="1.6" fill="${INK.blush}"/>` + (fang ? `<path d="M 1.3 1 L 4.7 1 L 3 4.1 Z" fill="#fff"/>` : "");
  const mouths: Partial<Record<TakoFace, () => string>> = {
    happy: () => at(F.mouth, open(6.6, 7, true)), excited: () => at(F.mouth, open(4.2, 5.4, false)),
    asleep: () => at(F.mouth, stroke("M -2.4 2.6 L 2.4 2.6", 3.2)), sideEye: () => at(F.mouth, stroke("M -2.4 4.2 L 2.4 4.2", 3.2)),
    crying: () => at(F.mouth, stroke("M -5.2 2.6 Q -2.6 -0.8 0 2.6 Q 2.6 6 5.2 2.6", 3.4)),
  };
  const [ta, tb] = F.eyes[0]!, tear = kind === "crying" ? at([(ta[0] + tb[0]) / 2, (ta[1] + tb[1]) / 2], `<path d="M 0 2.6 Q 5.6 10.8 0 14 Q -5.6 10.8 0 2.6 Z" fill="${INK.tear}" stroke="${line}" stroke-width="${wide(1.8)}" stroke-linejoin="round"/>`) : "";
  const drawnMouth = look.mouth ?? mouths[kind]?.() ?? mouth, down = (units: number, inner: string) => `<g transform="translate(${f(-sin * units * m)} ${f(cos * units * m)})">${inner}</g>`;
  const mid = (i: number): Point => { const [a, b] = F.eyes[i]!; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  if (look.wear === "shades") {
    const lens = `<rect x="-8.2" y="-6" width="16.4" height="11.5" rx="4.5" fill="${line}"/>`, [lc, rc] = [mid(0), mid(1)];
    const bridge = `<path d="M ${f(lc[0])} ${f(lc[1])} L ${f(rc[0])} ${f(rc[1])}" stroke="${line}" stroke-width="${f(3.4 * m)}"/>`;
    return `<g>${tear}${at(lc, lens)}${at(rc, lens)}${down(-2.8, bridge)}${down(8.7, drawnMouth)}${blush}</g>`;
  }
  if (look.wear === "moustache") {
    const centre: Point = [(mid(0)[0] + mid(1)[0]) / 2, (mid(0)[1] + mid(1)[1]) / 2];
    const whiskers = [-1, 1].map((side) => `<path d="M 0 2 C ${side * 4} -2 ${side * 11} 0.5 ${side * 13.5} -2.5 C ${side * 14} 5 ${side * 6} 9.5 0 5.5 Z" fill="${line}" stroke="${line}" stroke-width="${wide(1.6)}" stroke-linejoin="round"/>`).join("");
    return `<g>${down(-7, eyeOf(0) + eyeOf(1))}${down(3, at(centre, whiskers))}${blush}${tear}</g>`;
  }
  return `<g>${blush}${eyeOf(0)}${eyeOf(1)}${drawnMouth}${tear}</g>`;
}
