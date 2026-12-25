import { LOGO_ART, LOGO_FACE, LOGO_SHAPE } from "./logo-art.mjs";

export const GOLD = "#f6d38a";
/** The tako in one colour, as path data in its 600 frame: filled by the even-odd rule, its eyes and mouth are holes. */
export const LOGO_MARK = LOGO_SHAPE + LOGO_FACE;

const n = (v) => String(+v.toFixed(3));

/** The tako alone, its 600 frame drawn `size` wide with its corner at x, y. */
export function logoTako({ size = 1024, x = 0, y = 0 } = {}) {
  return `<g transform="translate(${n(x)} ${n(y)}) scale(${n(size / 600)})">${LOGO_ART}</g>`;
}

export function logoTile({ size = 1024, x = 0, y = 0, radius = 0, id = "logo-tile" } = {}) {
  return `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${radius}"/></clipPath>`
    + `<g clip-path="url(#${id})"><rect x="${x}" y="${y}" width="${size}" height="${size}" fill="${GOLD}"/>${logoTako({ size, x, y })}</g>`;
}

export const svg = (w, h, inner, extra = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"${extra}>${inner}</svg>`;
