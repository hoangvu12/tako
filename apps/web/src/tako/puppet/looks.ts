import type { TakoLookId } from "../../../../../packages/shared/tako-looks.ts";
import { faceMarkup } from "./face.ts";
import type { Point, TakoKey } from "./key.ts";
import { facePaint, type PuppetPaint, type PuppetParts } from "./paint.ts";
import { placements } from "./places.ts";
import { REST } from "./rest.ts";
import { BLUSH, EYE_WIDTH, INK, STROKE, mixInk } from "./style.ts";

const DARK = INK.line, GOLD = INK.gold, PINK = INK.blush, MOUTH_RED = INK.mouth, CREAM = "#fff6ea", TONGUE = "#f58aa5";
const n = (v: number) => (Math.round(v * 100) / 100).toString();

/** The key's face in face units (origin between the eyes, x along them, the mouth 13 wide), as a look draws on it. */
interface FaceSpot {
  /** Half the distance between the eyes' middles. */
  ex: number;
  eyes: [Point, Point][];
  mouth: Point;
  blush: Point[];
  /** Face units per frame pixel. */
  unit: number;
  /** How much finer the face's lines are drawn on this body. */
  fine: number;
  /** The colour of the face's own lines. */
  line: string;
  /** The body's colour. */
  ink: string;
  id: string;
}

/**
 * A look's face parts in face units. `calm` replaces parts of the calm face and shows only on it; `worn` shows on every face:
 * its mouth (markup, or "" for none) in place of the face's own.
 */
interface LookFace {
  calm?: { eyes?: string[]; mouth?: string; under?: string };
  worn?: { mouth?: string; under?: string; over?: string };
}

/**
 * A look's parts on the body, in face units carried by the key's body box: behind the body, clipped to it under the face, over it
 * (`front`), held in front (they turn with the body and pass behind it as the face goes out of sight), and a cover in another colour
 * with the face showing through an opening.
 */
interface LookBody {
  behind?: string;
  clipped?: string;
  front?: string;
  /** On the body, in front of it while the face shows and behind it while the face is away. */
  around?: string;
  held?: string;
  /** Held out past the body's sides. */
  heldWide?: string;
  cover?: PuppetParts["cover"];
}

interface Look {
  face?: (s: FaceSpot) => LookFace;
  body?: (ink: string) => LookBody;
}

const line = (d: string, w: number, colour: string = DARK) => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
const shape = (d: string, fill: string, w = 2) => `<path d="${d}" style="fill:${fill}" stroke="${DARK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const both = (f: (side: number) => string) => f(-1) + f(1);
const star = (cx: number, cy: number, outer: number, inner: number) => `M ${Array.from({ length: 10 }, (_, i) => { const a = (Math.PI * i) / 5 - Math.PI / 2, r = i % 2 ? inner : outer; return `${n(cx + r * Math.cos(a))} ${n(cy + r * Math.sin(a))}`; }).join(" L ")} Z`;
const nub = (ink: string, x: number, y: number, turn: number, rx = 4.4, ry = 3.2) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" style="fill:${ink}" stroke="${DARK}" stroke-width="2.4" transform="rotate(${turn} ${x} ${y})"/>`;

const eyeWidth = (s: FaceSpot) => EYE_WIDTH * s.fine * s.unit;
const dash = (s: FaceSpot, i: number) => line(`M ${n(s.eyes[i]![0][0])} ${n(s.eyes[i]![0][1])} L ${n(s.eyes[i]![1][0])} ${n(s.eyes[i]![1][1])}`, eyeWidth(s), s.line);
const eyeAt = (s: FaceSpot, i: number, inner: string) => `<g transform="translate(${n((i ? 1 : -1) * s.ex)} 0)">${inner}</g>`;
const eyes = (s: FaceSpot, f: (side: number) => string) => [eyeAt(s, 0, f(-1)), eyeAt(s, 1, f(1))];
const mouthAt = (s: FaceSpot, inner: string) => `<g transform="translate(${n(s.mouth[0])} ${n(s.mouth[1])})">${inner}</g>`;
const openMouth = (s: FaceSpot, half: number, deep: number, fang: boolean) => mouthAt(s, `<path d="M ${-half} 0.2 L ${half} 0.2 Q ${half} ${n(deep + 0.2)} 0 ${n(deep + 0.2)} Q ${-half} ${n(deep + 0.2)} ${-half} 0.2 Z" fill="${MOUTH_RED}" stroke="${DARK}" stroke-width="1.9" stroke-linejoin="round"/>`
  + `<ellipse cx="0" cy="${n(deep - 1.7)}" rx="${n(half * 0.55)}" ry="1.6" fill="${PINK}"/>` + (fang ? '<path d="M 1.3 1 L 4.7 1 L 3 4.1 Z" fill="#fff"/>' : ""));
const tongueOut = (s: FaceSpot, size = 1) => mouthAt(s, `<path transform="scale(${size})" d="M -2.3 1 Q -2.6 6.4 0 6.4 Q 2.6 6.4 2.3 1 Z" fill="${TONGUE}" stroke="${DARK}" stroke-width="${n(1.3 / size)}" stroke-linejoin="round"/>`);
const lens = (fill: string, opacity: number, w: number, half: number, high: number) => `<rect x="${-half}" y="${-high}" width="${2 * half}" height="${2 * high}" rx="${n(high * 0.72)}" fill="${fill}" fill-opacity="${opacity}" stroke="${DARK}" stroke-width="${w}"/>`;
const frame = (s: FaceSpot, w: number, half: number) => line(`M ${n(-s.ex + half)} -1.5 L ${n(s.ex - half)} -1.5 M ${n(-s.ex - half)} -1.5 L -40 -5.5 M ${n(s.ex + half)} -1.5 L 40 -5.5`, w);
const OPENING = [0.8, 2.5, 22.5, 12.5] as const;
const HOOD_BLUE = "#7aa7d9";

const HEADPHONE_LINE = 6.4;
const HAT_SCALE = 1.1081;
const headphonePieces = (band: number, cup: number) => `<path d="M -35 -4 Q -38 -47 0 -47 Q 38 -47 35 -4" fill="none" stroke-width="${band}"/>`
  + `<rect x="-43" y="-11" width="10" height="21" rx="4.5" stroke-width="${cup}"/><rect x="33" y="-11" width="10" height="21" rx="4.5" stroke-width="${cup}"/>`;

/** Where the headphones sit on the standing drawing, in face units: as worn on its head, the band over the top and a cup on each side. */
const HEADPHONES_ON_REST = (() => {
  const ul = Math.hypot(...REST.up), up = [REST.up[0] / ul, REST.up[1] / ul] as const, top = [REST.head[0] + up[0] * STROKE * 0.5, REST.head[1] + up[1] * STROKE * 0.5] as const;
  const turn = Math.atan2(up[0], -up[1]), cos = Math.cos(turn), sin = Math.sin(turn), { toFace } = placements(REST);
  const worn = ([x, y]: Point): Point => { const px = HAT_SCALE * 0.97 * x, py = HAT_SCALE * (0.8 * (y + 4) - 4 + 30); return toFace([top[0] + cos * px - sin * py, top[1] + sin * px + cos * py]); };
  const o = worn([0, 0]), x = worn([1, 0]), y = worn([0, 1]);
  return `matrix(${[x[0] - o[0], x[1] - o[1], y[0] - o[0], y[1] - o[1], o[0], o[1]].map((v) => v.toFixed(4)).join(" ")})`;
})();

/** The calm face in face units with some of its parts replaced. */
function calmFace(s: FaceSpot, { eyes: eye = [dash(s, 0), dash(s, 1)], mouth = mouthAt(s, line("M -5 -1.1 Q -2.5 3.4 0 -1.1 Q 2.5 3.4 5 -1.1", eyeWidth(s) * 0.86, s.line)), under = "", over = "" }:
  { eyes?: string[]; mouth?: string; under?: string; over?: string }): string {
  const blush = s.blush.map(([x, y], i) => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(BLUSH.rx * s.fine * s.unit)}" ry="${n(BLUSH.ry * s.fine * s.unit)}" fill="${PINK}" transform="rotate(${i ? 10 : -10} ${n(x)} ${n(y)})"/>`).join("");
  return under + blush + eye.join("") + mouth + over;
}

const LOOKS: Partial<Record<TakoLookId, Look>> = {
  headphones: { body: (ink) => ({ around: `<g transform="${HEADPHONES_ON_REST}" stroke-linejoin="round" stroke-linecap="round"><g fill="${DARK}" stroke="${DARK}">${headphonePieces(4 + HEADPHONE_LINE, HEADPHONE_LINE)}</g><g style="fill:${ink};stroke:${ink}">${headphonePieces(4, 0)}</g></g>` }) },
  smug: { face: (s) => ({ calm: { eyes: eyes(s, () => `<path d="M -6.4 -1.6 L 6.4 -2.6 A 6.4 5.2 0 0 1 -6.4 -1.6 Z" fill="#fff" stroke="${DARK}" stroke-width="2" stroke-linejoin="round"/><circle cx="2.7" cy="0.7" r="2.8" fill="${DARK}"/>${line("M -7 -1.6 L 7 -2.7", 3, s.line)}`) } }) },
  worried: { face: (s) => ({ calm: { eyes: eyes(s, (side) => `<circle r="5.4" fill="#fff" stroke="${DARK}" stroke-width="2"/><circle cx="-1.2" cy="-1.4" r="2.7" fill="${DARK}"/>${line(`M ${side * 5} -7.8 L ${side * -4} -10.8`, 2.3, s.line)}`),
    mouth: mouthAt(s, line("M -3 1.8 Q 0 -0.8 3 1.8", eyeWidth(s) * 0.86, s.line)) } }) },
  "wide-eyes": { face: (s) => ({ calm: { eyes: eyes(s, () => `<circle r="6" fill="#fff" stroke="${DARK}" stroke-width="2.2"/><circle r="3.1" fill="${DARK}"/><circle cx="-1.1" cy="-1.1" r="1" fill="#fff"/>`),
    mouth: mouthAt(s, `<ellipse cx="0" cy="1.6" rx="1.9" ry="2.3" fill="${MOUTH_RED}" stroke="${DARK}" stroke-width="1.4"/>`) } }) },
  "star-eyes": { face: (s) => ({ calm: { eyes: eyes(s, () => shape(star(0, 0.4, 6.8, 3.1), GOLD, 1.7)), mouth: openMouth(s, 4.2, 5.4, false) } }) },
  "heart-eyes": { face: (s) => ({ calm: { eyes: eyes(s, () => shape("M 0 5.8 C -7.8 0.6 -6.2 -5.8 -2.7 -5.4 C -1 -5.2 0 -3.8 0 -2.7 C 0 -3.8 1 -5.2 2.7 -5.4 C 6.2 -5.8 7.8 0.6 0 5.8 Z", "#f0507a", 1.7)), mouth: openMouth(s, 4.2, 5.4, false) } }) },
  deadpan: { face: (s) => ({ calm: { eyes: eyes(s, () => `<rect x="-6" y="-2.3" width="12" height="4.6" rx="2.3" fill="${s.line}"/>`), mouth: mouthAt(s, line("M -2.6 2 L 2.6 2", eyeWidth(s) * 0.8, s.line)) } }) },
  wink: { face: (s) => ({ calm: { eyes: [dash(s, 0), eyeAt(s, 1, `<ellipse rx="3.5" ry="4.7" fill="${s.line}"/>`)], under: tongueOut(s) } }) },
  "white-glasses": { face: (s) => ({ calm: { eyes: [] }, worn: { over: frame(s, 3, 8.6) + both((side) => `<g transform="translate(${n(side * s.ex)} 0)">${lens("#ffffff", 1, 3, 8.6, 6.4)}</g>`) } }) },
  glasses: { face: (s) => ({ worn: { over: frame(s, 2.6, 9.8) + both((side) => `<g transform="translate(${n(side * s.ex)} 0)">${lens("#ffffff", 0.14, 2.6, 9.8, 7.4)}</g>`) } }) },
  visor: { face: (s) => ({ calm: { eyes: [] }, worn: { over: `<linearGradient id="${s.id}v" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#ff5b8a"/><stop offset="0.5" stop-color="#ffd45b"/><stop offset="1" stop-color="#5bd6ff"/></linearGradient>`
    + line(`M ${n(-s.ex - 9)} -2 L -40 -6 M ${n(s.ex + 9)} -2 L 40 -6`, 2.6)
    + `<path d="M ${n(-s.ex - 9.5)} -5.6 L ${n(s.ex + 9.5)} -5.6 Q ${n(s.ex + 10.5)} 2 ${n(s.ex + 3)} 5.6 L ${n(s.ex - 6)} 5.6 Q 0 -1.6 ${n(-s.ex + 6)} 5.6 L ${n(-s.ex - 3)} 5.6 Q ${n(-s.ex - 10.5)} 2 ${n(-s.ex - 9.5)} -5.6 Z" fill="url(#${s.id}v)" stroke="${DARK}" stroke-width="2.4" stroke-linejoin="round"/>` } }) },
  "face-mask": { face: () => ({ worn: { over: line("M -12.3 5.5 L -34 7.5 M 12.3 5.5 L 34 7.5 M -11.5 11.5 L -34 13 M 11.5 11.5 L 34 13", 1.6)
    + shape("M -12.5 4 Q 0 0 12.5 4 L 11.5 12.5 Q 0 18 -11.5 12.5 Z", "#c9ece1") + line("M -7 7.8 Q 0 6.2 7 7.8 M -6.5 11.3 Q 0 10.3 6.5 11.3", 1, "#8fc4b4") } }) },
  gentleman: { face: (s) => {
    const chain = `M ${n(s.ex + 6.5)} 5 Q ${n(s.ex + 12)} 16 ${n(s.ex + 8)} 34`;
    const monocle = line(chain, 3.2) + line(chain, 1.2, GOLD) + `<circle cx="${n(s.ex)}" cy="0" r="8" fill="#fff" fill-opacity="0.25" stroke="${DARK}" stroke-width="3.6"/><circle cx="${n(s.ex)}" cy="0" r="8" fill="none" stroke="${GOLD}" stroke-width="1.6"/>`;
    return { worn: { mouth: "", over: monocle + mouthAt(s, both((side) => `<path transform="translate(0 3.4) scale(0.66)" d="M 0 0.5 C ${side * 4} -3.5 ${side * 11} -1 ${side * 13.5} -4 C ${side * 14} 3.5 ${side * 6} 8 0 4 Z" fill="#ffffff" stroke="${DARK}" stroke-width="1.7" stroke-linejoin="round"/>`)) } };
  } },
  fang: { face: (s) => ({ worn: { over: mouthAt(s, `<path d="M 1 0.5 L 6.6 -0.1 L 4.2 7 Z" fill="#fff" stroke="${DARK}" stroke-width="1.3" stroke-linejoin="round"/>`) } }) },
  "shark-teeth": { face: (s) => ({ worn: { mouth: mouthAt(s, `<path d="M -8.5 -0.6 Q 0 2.4 8.5 -0.6 Q 7 8 0 8 Q -7 8 -8.5 -0.6 Z" fill="${MOUTH_RED}" stroke="${DARK}" stroke-width="1.9" stroke-linejoin="round"/>`
    + [-5.6, -2.8, 0, 2.8, 5.6].map((x) => { const y = 0.9 - 1.5 * (x / 8.5) ** 2 + 0.3; return `<path d="M ${n(x - 1.4)} ${n(y)} L ${n(x + 1.4)} ${n(y)} L ${x} ${n(y + 3.4)} Z" fill="#fff"/>`; }).join("")) } }) },
  "buck-teeth": { face: (s) => ({ worn: { over: mouthAt(s, `<rect x="-2.8" y="0" width="2.7" height="4" rx="0.7" fill="#fff" stroke="${DARK}" stroke-width="0.9"/><rect x="0.1" y="0" width="2.7" height="4" rx="0.7" fill="#fff" stroke="${DARK}" stroke-width="0.9"/>`) } }) },
  "tongue-out": { face: (s) => ({ worn: { under: tongueOut(s, 1.45) } }) },
  cookie: { face: (s) => ({ worn: { over: mouthAt(s, `<circle cx="0" cy="5.4" r="8.8" fill="#d9a066" stroke="${DARK}" stroke-width="2.1"/>`
    + [[-3.6, 2], [3, 3.2], [-0.6, 7.4], [4.4, 8.4], [-5, 7.6], [0.6, 11.4]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.15" fill="#6b3f24"/>`).join("")) } }) },
  mic: {
    face: (s) => ({ calm: { mouth: openMouth(s, 4.2, 5.4, false) } }),
    body: (ink) => ({ held: line("M 23 15 L 12.5 9.6", 4.6) + line("M 23 15 L 12.5 9.6", 2, "#8d8a99") + `<circle cx="10" cy="8.3" r="4" fill="#d5d3dd" stroke="${DARK}" stroke-width="1.8"/>` + nub(ink, 24, 15.6, -25) }),
  },
  lightsticks: {
    face: (s) => ({ calm: { mouth: openMouth(s, 6.6, 7, true) } }),
    body: (ink) => ({ heldWide: both((side) => `<g transform="translate(${side * 31.5} -3.5) rotate(${side * 14})"><rect x="-2.7" y="-12" width="5.4" height="17" rx="2.7" style="fill:${mixInk(ink, "#ffffff", 0.7)}" stroke="${DARK}" stroke-width="1.9"/><rect x="-2.7" y="5" width="5.4" height="6.5" rx="1.6" fill="${DARK}"/></g>`)
      + nub(ink, -27.2, 7, 35) + nub(ink, 29.6, 7, -35) }),
  },
  laptop: { body: (ink) => ({ held: `<path d="M -15.5 16.5 L 15.5 16.5 Q 17.5 16.5 17.5 18.5 L 17.5 33 L -17.5 33 L -17.5 18.5 Q -17.5 16.5 -15.5 16.5 Z" fill="#dcdae4" stroke="${DARK}" stroke-width="2.2" stroke-linejoin="round"/>`
    + `<rect x="-21.5" y="32.4" width="43" height="3.8" rx="1.9" fill="#bdbac8" stroke="${DARK}" stroke-width="2"/><circle cx="0" cy="24.5" r="2.7" style="fill:${mixInk(ink, "#ffffff", 0.35)}"/>` }) },
  book: { body: (ink) => {
    const cover = mixInk(ink, DARK, 0.5), page = "M -14.6 17.4 Q -8 15.6 0 18.2 Q 8 15.6 14.6 17.4";
    return { held: line(page, 3.6) + line(page, 1.6, CREAM) + shape("M 0 19.5 Q -8 17 -15.5 18.5 L -15.5 30.5 Q -8 29 0 31.5 Z", cover) + shape("M 0 19.5 Q 8 17 15.5 18.5 L 15.5 30.5 Q 8 29 0 31.5 Z", cover)
      + `<rect x="4.2" y="21.6" width="7.6" height="2.6" rx="1" fill="${GOLD}" transform="rotate(-6 8 23)"/>` + nub(ink, -16, 26, 80, 3.4, 2.8) + nub(ink, 16, 26, -80, 3.4, 2.8) };
  } },
  mug: { body: (ink) => {
    const handle = "M 14 14.6 Q 9.4 15 10 18.2 Q 10.6 20.8 14.4 20";
    return { held: line(handle, 4.2) + line(handle, 1.5, CREAM) + shape("M 13.5 12.5 L 23.8 12.5 L 22.8 22 Q 18.6 23.5 14.5 22 Z", CREAM) + line("M 16.4 9.6 Q 14.8 7.4 16.6 5.4 M 20.6 9.6 Q 19 7.4 20.8 5.4", 1.3, "#ffffff") + nub(ink, 25.6, 18.4, -75, 3.6, 3) };
  } },
  sunflower: { body: (ink) => {
    const stem = "M -27 15 Q -31.5 6 -30.5 -2";
    return { heldWide: line(stem, 3.8) + line(stem, 1.6, "#5fae5a") + `<circle cx="-30.5" cy="-7" r="9" fill="${DARK}"/>`
      + Array.from({ length: 8 }, (_, i) => { const a = (Math.PI * i) / 4; return `<circle cx="${n(-30.5 + 5 * Math.cos(a))}" cy="${n(-7 + 5 * Math.sin(a))}" r="3" fill="#f6c343"/>`; }).join("") + `<circle cx="-30.5" cy="-7" r="3.7" fill="#6b3f24"/>` + nub(ink, -26.6, 15.2, 30) };
  } },
  "neck-bow": { face: (s) => ({ worn: { over: shape("M 0 13.5 L -13 7.5 Q -15.5 13.5 -13 19.5 Z M 0 13.5 L 13 7.5 Q 15.5 13.5 13 19.5 Z", mixInk(s.ink, "#ffffff", 0.6)) + `<circle cx="0" cy="13.5" r="3.3" fill="${GOLD}" stroke="${DARK}" stroke-width="1.8"/>` } }) },
  suit: {
    face: () => ({ worn: { over: shape("M -8 11.6 L 8 11.6 L 0 27 Z", "#ffffff", 1.8) + shape("M -2.5 15.6 L 2.5 15.6 L 4.4 26.5 L 0 30.5 L -4.4 26.5 Z", "#e0465a", 1.7) + shape("M -3.3 11.6 L 3.3 11.6 L 2.5 15.6 L -2.5 15.6 Z", "#e0465a", 1.7)
      + both((side) => shape(`M ${side * 11} 10.2 L ${side * 1.6} 11.8 L ${side * 7} 17 Z`, "#ffffff", 1.8)) } }),
    body: (ink) => ({ clipped: `<path d="M -90 6 L -40 9.5 Q 0 15.5 40 9.5 L 90 6 L 90 120 L -90 120 Z" style="fill:${mixInk(ink, DARK, 0.66)}"/>` + line("M -90 6 L -40 9.5 Q 0 15.5 40 9.5 L 90 6", 2) }),
  },
  cape: {
    face: () => ({ worn: { over: `<circle cx="0" cy="12.8" r="3.2" fill="${GOLD}" stroke="${DARK}" stroke-width="1.7"/>` } }),
    body: (ink) => {
      const shade = mixInk(ink, DARK, 0.5);
      return { behind: `<path d="M -22 0 Q -36 18 -37.5 38.5 Q 0 42 37.5 38.5 Q 36 18 24 0 Z" style="fill:${shade}" stroke="${DARK}" stroke-width="2.4" stroke-linejoin="round"/>`,
        clipped: shape("M -90 4 L -40 7 Q -16 12 -3 12.5 Q -17 24 -19.5 50 L -21 120 L -90 120 Z", shade) + shape("M 90 4 L 40 7 Q 16 12 3 12.5 Q 17 24 19.5 50 L 21 120 L 90 120 Z", shade) };
    },
  },
  blanket: { body: () => ({ cover: { colour: "#fbf1dd", opening: OPENING },
    front: line("M -19 15 Q -8 21 -6 28", 1.6, "#c9b99a") + [[-22, -8], [22, -9], [0, -16], [-13, 22], [15, 23], [24, 13], [4, 27]].map(([x, y]) => shape(star(x!, y!, 2.2, 1), GOLD, 0)).join("") }) },
  "shark-hood": {
    face: () => {
      const [cx, cy, rx, ry] = OPENING;
      return { worn: { over: Array.from({ length: 7 }, (_, i) => {
        const a = Math.PI * (1.18 + (0.64 * i) / 6), x = cx + rx * Math.cos(a), y = cy + ry * Math.sin(a), w = 2.4;
        return `<path d="M ${n(x - w)} ${n(y - 0.6)} L ${n(x + w)} ${n(y - 0.6)} L ${n(x * 0.93)} ${n(y + 4.2)} Z" fill="#fff" stroke="${DARK}" stroke-width="0.8" stroke-linejoin="round"/>`;
      }).join("") } };
    },
    body: () => ({ behind: shape("M -6 -24 Q 0 -38 9.5 -36.5 Q 5.5 -30 8 -23.5 Z", HOOD_BLUE, 2.6), cover: { colour: HOOD_BLUE, opening: OPENING } }),
  },
};


const bodies = new Map<string, LookBody>();
function bodyOf(id: TakoLookId, make: (ink: string) => LookBody, ink: string): LookBody {
  const asked = `${id} ${ink}`;
  let body = bodies.get(asked);
  if (!body) {
    body = make(ink);
    bodies.set(asked, body);
  }
  return body;
}

/** A look's own parts drawn on one key (already on its body), for `drawKey`. */
export function lookParts(id: TakoLookId, key: TakoKey, paint: PuppetPaint, uid: string): PuppetParts {
  const look = LOOKS[id];
  if (!look) return {};
  const at = placements(key), on = (transform: string, inner = "") => (inner ? `<g transform="${transform}">${inner}</g>` : "");
  const body = look.body ? bodyOf(id, look.body, paint.ink) : {};
  const parts: PuppetParts = {
    behind: on(at.body, body.behind) + (at.heldBehind ? on(at.body, body.around) + on(at.held, body.held) + on(at.heldWide, body.heldWide) : ""),
    clipped: on(at.body, body.clipped),
    over: on(at.body, body.front) + (at.heldBehind ? "" : on(at.body, body.around) + on(at.held, body.held) + on(at.heldWide, body.heldWide)),
    cover: body.cover,
  };
  if (!look.face || key.faceOn <= 1e-6) return parts;
  const F = key.face, spot: FaceSpot = {
    ex: at.eyeHalfSpan, eyes: F.eyes.map(([a, b]): [Point, Point] => [at.toFace(a), at.toFace(b)]), mouth: at.toFace(F.mouth), blush: F.blush.map(at.toFace),
    unit: at.faceScale, fine: paint.faceLines, line: paint.faceInk, ink: paint.ink, id: uid,
  };
  const { calm = {}, worn = {} } = look.face(spot);
  if (paint.face === "content") {
    parts.face = on(at.face, calmFace(spot, { eyes: calm.eyes, mouth: worn.mouth ?? calm.mouth, under: (calm.under ?? "") + (worn.under ?? ""), over: worn.over }));
  } else if (worn.mouth !== undefined || worn.under || worn.over) {
    parts.face = on(at.face, worn.under) + faceMarkup(F, { ...facePaint(paint), mouth: worn.mouth === undefined ? undefined : on(at.face, worn.mouth) }) + on(at.face, worn.over);
  }
  return parts;
}
