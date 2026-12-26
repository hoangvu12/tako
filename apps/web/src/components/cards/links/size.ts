import type { CardLayout, CardSize } from "../view";

export interface LinksLayout extends CardLayout {
  form: "one" | "tiles" | "rows";
  noteLines: number;
}

export const ONE = { widest: 354, narrowest: 220, height: 72 };
export const TILE = { width: 240, picture: 126, gap: 10, plain: 187, aroundNote: 199, noteLine: 20, noteWidth: 212, fewestNoteLines: 2, mostNoteLines: 3, most: 5 };
export const ROWS = { width: 520, row: 64, gap: 8, more: 38, folded: 4 };
const BESIDE_STRIP = 82;

let pen: CanvasRenderingContext2D | null | undefined;

function linesOf(note: string): number {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return 1;
  pen.font = `14px ${getComputedStyle(document.body).fontFamily}`;
  const space = pen.measureText(" ").width;
  let lines = 1, used = 0;
  for (const word of note.split(" ")) {
    const width = pen.measureText(word).width;
    if (used > 0 && used + space + width > TILE.noteWidth) { lines += 1; used = width; }
    else used += (used > 0 ? space : 0) + width;
  }
  return lines;
}

export const size: CardSize<"links", LinksLayout> = ({ links }, room) => {
  if (links.length === 1) {
    return { form: "one", noteLines: 0, width: Math.max(0, Math.min(ONE.widest, room, Math.max(room / 2, Math.min(ONE.narrowest, room - BESIDE_STRIP)))), height: ONE.height };
  }
  if (links.length <= TILE.most) {
    const notes = links.flatMap(({ note }) => (note ? [linesOf(note)] : []));
    const noteLines = notes.length ? Math.min(TILE.mostNoteLines, Math.max(TILE.fewestNoteLines, ...notes)) : 0;
    const all = links.length * TILE.width + (links.length - 1) * TILE.gap;
    return {
      form: "tiles", noteLines,
      width: Math.min(all, Math.max(room - BESIDE_STRIP, Math.min(room, TILE.width))),
      height: noteLines ? TILE.aroundNote + noteLines * TILE.noteLine : TILE.plain,
    };
  }
  return { form: "rows", noteLines: 0, width: Math.min(ROWS.width, room), height: ROWS.folded * (ROWS.row + ROWS.gap) + ROWS.more };
};
