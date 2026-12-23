import type { Size } from "./placing.ts";

export interface Sheet extends Size {
  scale: number;
  labelPlaces: Array<{ x: number; y: number; w: number }>;
}

/** Every Claude model sees an image within these limits as it was sent. The newest ones take larger images, older ones get them shrunk. */
const MOST_SIDE = 1568;
const MOST_PIXELS = 1_200_000;
const MOST_SCALE = 2;

export const LABEL_HEIGHT = 18;
const LABEL_MIN_WIDTH = 90;
const GAP = 12;

export const MOST_SHEETS = 4;
export const MOST_ON_SHEET = 60;
const READABLE_SCALE = 0.4;

const isAllowed = ({ w, h }: Size) => w <= MOST_SIDE && h <= MOST_SIDE && w * h <= MOST_PIXELS;

export const scaleFor = ({ w, h }: Size): number => Math.min(MOST_SCALE, MOST_SIDE / Math.max(w, h), Math.sqrt(MOST_PIXELS / (w * h)));

function inRows(boxes: readonly Size[], scale: number, width: number): Sheet {
  const labelPlaces: Sheet["labelPlaces"] = [];
  let x = GAP, y = GAP, rowHeight = 0, widest = 0;
  for (const box of boxes) {
    const w = Math.max(LABEL_MIN_WIDTH, box.w * scale);
    if (x > GAP && x + w + GAP > width) {
      x = GAP;
      y += rowHeight + GAP;
      rowHeight = 0;
    }
    labelPlaces.push({ x, y, w });
    x += w + GAP;
    rowHeight = Math.max(rowHeight, LABEL_HEIGHT + box.h * scale);
    widest = Math.max(widest, x);
  }
  return { w: Math.ceil(widest), h: Math.ceil(y + rowHeight + GAP), scale, labelPlaces };
}

function largestSheet(boxes: readonly Size[]): Sheet {
  let best = inRows(boxes, 0, MOST_SIDE);
  for (let width = 200; width <= MOST_SIDE; width += 72) {
    let low = best.scale, high = MOST_SCALE;
    while (high - low > 0.005) {
      const scale = (low + high) / 2, sheet = inRows(boxes, scale, width);
      if (isAllowed(sheet)) [best, low] = [sheet, scale];
      else high = scale;
    }
  }
  return best;
}

export function fewestReadableSheets(boxes: readonly Size[]): Sheet[] {
  for (let count = Math.ceil(boxes.length / MOST_ON_SHEET); ; count++) {
    const each = Math.ceil(boxes.length / count);
    const sheets = Array.from({ length: Math.ceil(boxes.length / each) }, (_, at) => largestSheet(boxes.slice(at * each, (at + 1) * each)));
    if (count >= Math.min(MOST_SHEETS, boxes.length) || sheets.every(({ scale }) => scale >= READABLE_SCALE)) return sheets;
  }
}
