export const PLUM = "#604878";
export const INK = "#ffffff";

const BODY_START = [34, 22];
const WAVES = [[25.5, 34, 17, 22], [8.5, 34, 0, 22], [-8.5, 34, -17, 22], [-25.5, 34, -34, 22]];
const DOME = [[-41, -8, -25, -31, 0, -31], [25, -31, 41, -8, 34, 22]];
const EARS = [-1, 1].map((side) => ({ cx: side * 25, cy: -25, rx: 13.5, ry: 8.5, tilt: -side * 32 }));
const SOFT_EYE = { reach: 4.5, rise: 1.1, width: 4.2 };
const CAT_MOUTH = { half: 5, sag: 2.25, width: 3.6 };
const LOGO_FACE = { x: 69, y: 71, scale: 1.55, rotate: -9.5, eyeX: 23.5, eye: 1.15, slant: 1.15, eyeStroke: 1.15, mouth: 1.15, mouthStroke: 1.15, mouthY: 0.345 };
const SMALL_LOGO_FACE = { ...LOGO_FACE, y: 67, eyeX: 25, eye: 1.8, slant: 1.8, eyeStroke: 1.9, mouth: 1.5, mouthStroke: 1.9, mouthY: 9 };
const MARK_FACE = { y: -3, eyeX: 18.8, eye: 1.25, slant: 1.25, eyeStroke: 1.25, mouth: 1.25, mouthStroke: 1.25, mouthY: 0.375 };
const SMALL_MARK_FACE = { y: -7, eyeX: 19.5, eye: 1.6, slant: 0.8, eyeStroke: 1.9, mouth: 1.8, mouthStroke: 1.5, mouthY: 8.5 };

const n = (v) => String(+v.toFixed(3));

function placer({ x = 0, y = 0, scale = 1, rotate = 0 }) {
  const cos = Math.cos((rotate * Math.PI) / 180), sin = Math.sin((rotate * Math.PI) / 180);
  return {
    at: ([px, py]) => `${n(x + scale * (px * cos - py * sin))} ${n(y + scale * (px * sin + py * cos))}`,
    arc: (rx, ry, tilt, clockwise) => `A${n(rx * scale)} ${n(ry * scale)} ${n(tilt + rotate)} 0 ${clockwise ? 1 : 0} `,
  };
}

// Body and ears wind clockwise and the face counter-clockwise: under SVG's non-zero fill rule the face becomes holes
// while the ears' overlap with the body stays filled.
function takoPath(place) {
  const { at, arc } = placer(place);
  const body = `M${at(BODY_START)}${WAVES.map(([cx, cy, ex, ey]) => `Q${at([cx, cy])} ${at([ex, ey])}`).join("")}${DOME.map(([a, b, c, d, e, f]) => `C${at([a, b])} ${at([c, d])} ${at([e, f])}`).join("")}Z`;
  const ears = EARS.map(({ cx, cy, rx, ry, tilt }) => {
    const dx = rx * Math.cos((tilt * Math.PI) / 180), dy = rx * Math.sin((tilt * Math.PI) / 180);
    return `M${at([cx + dx, cy + dy])}${arc(rx, ry, tilt, true)}${at([cx - dx, cy - dy])}${arc(rx, ry, tilt, true)}${at([cx + dx, cy + dy])}Z`;
  });
  return body + ears.join("");
}

const towards = ([fx, fy], [tx, ty], distance) => {
  const length = Math.hypot(tx - fx, ty - fy);
  return [fx + ((tx - fx) / length) * distance, fy + ((ty - fy) / length) * distance];
};

function closedEyes({ at, arc }, { eyeX, eye, slant, eyeStroke }) {
  const r = (SOFT_EYE.width * eyeStroke) / 2;
  return [-1, 1].map((side) => {
    const [low, high] = [[eyeX + SOFT_EYE.reach * eye, SOFT_EYE.rise * slant], [eyeX - SOFT_EYE.reach * eye, -SOFT_EYE.rise * slant]];
    const [from, to] = side > 0 ? [high, low] : [[-low[0], low[1]], [-high[0], high[1]]];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const [nx, ny] = [(-(to[1] - from[1]) / length) * r, ((to[0] - from[0]) / length) * r];
    const turn = arc(r, r, 0, false);
    return `M${at([from[0] + nx, from[1] + ny])}L${at([to[0] + nx, to[1] + ny])}${turn}${at([to[0] - nx, to[1] - ny])}L${at([from[0] - nx, from[1] - ny])}${turn}${at([from[0] + nx, from[1] + ny])}Z`;
  }).join("");
}

function catMouth({ at, arc }, { mouth, mouthStroke, mouthY }) {
  const half = CAT_MOUTH.half * mouth, sag = CAT_MOUTH.sag * mouth, r = (CAT_MOUTH.width * mouthStroke) / 2, y = mouthY;
  const bowl = ((half / 2) ** 2 + sag ** 2) / (2 * sag);
  const outer = bowl + r, inner = bowl - r;
  const left = [-half, y], middle = [0, y], right = [half, y];
  const leftBowl = [-half / 2, y + sag - bowl], rightBowl = [half / 2, y + sag - bowl];
  const chin = [0, leftBowl[1] + Math.sqrt(outer ** 2 - (half / 2) ** 2)];
  const under = arc(outer, outer, 0, false), over = arc(inner, inner, 0, true), tip = arc(r, r, 0, false);
  return `M${at(towards(leftBowl, left, outer))}${under}${at(chin)}${under}${at(towards(rightBowl, right, outer))}`
    + `${tip}${at(towards(rightBowl, right, inner))}${over}${at(towards(rightBowl, middle, inner))}`
    + `${tip}${at(towards(leftBowl, middle, inner))}${over}${at(towards(leftBowl, left, inner))}${tip}${at(towards(leftBowl, left, outer))}Z`;
}

const facePath = ({ eyeX, eye, slant, eyeStroke, mouth, mouthStroke, mouthY, ...place }) => closedEyes(placer(place), { eyeX, eye, slant, eyeStroke }) + catMouth(placer(place), { mouth, mouthStroke, mouthY });

const TILE = { x: 66, y: 88, scale: 2.05, rotate: -9 };
const scaled = ({ x, y, scale, ...rest }, unit) => ({ ...rest, x: x * unit, y: y * unit, scale: scale * unit });

export function logoTako({ unit = 1, small = false } = {}) {
  return takoPath(scaled(TILE, unit)) + facePath(scaled(small ? SMALL_LOGO_FACE : LOGO_FACE, unit));
}

export function logoTile({ size = 1024, x = 0, y = 0, radius = 0, small = false, id = "logo-tile" } = {}) {
  return `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${radius}"/></clipPath>`
    + `<g clip-path="url(#${id})"><g transform="translate(${x} ${y}) scale(${n(size / 128)})"><rect width="128" height="128" fill="${PLUM}"/><path fill="${INK}" d="${logoTako({ small })}"/></g></g>`;
}

const MARK_LEFT = -37.31, MARK_TOP = -35.16, MARK_BOTTOM = 28;

export function markPath({ cx, cy, width, small = false }) {
  const scale = width / (-2 * MARK_LEFT);
  const place = { x: cx, y: cy - scale * ((MARK_TOP + MARK_BOTTOM) / 2), scale };
  const face = small ? SMALL_MARK_FACE : MARK_FACE;
  return takoPath(place) + facePath({ ...face, x: place.x, y: place.y + scale * face.y, scale });
}

export const svg = (w, h, inner, extra = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"${extra}>${inner}</svg>`;
