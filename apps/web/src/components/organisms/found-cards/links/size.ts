import { isNarrow } from "@/components/organisms/found-cards/frame/layout";
import { textWidth } from "@/components/organisms/found-cards/frame/measure";
import type { CardLayout, CardSize } from "@/components/organisms/found-cards/view";

export interface LinksLayout extends CardLayout {
  form: "one" | "tiles" | "rows";
  noteLines: number;
}

export const ONE = { widest: 354, height: 72 };
export const TILE = { width: 240, gap: 10, plain: 187, aroundNote: 199, noteLine: 20, noteWidth: 212, fewestNoteLines: 2, mostNoteLines: 3, most: 3 };
export const ROWS = { width: 520, row: 64, gap: 8, more: 38, folded: 4 };
const BESIDE_STRIP = 82;

function linesOf(note: string): number {
  const space = textWidth(" ") ?? 0;
  let lines = 1, used = 0;
  for (const word of note.split(" ")) {
    const width = textWidth(word) ?? 0;
    if (used > 0 && used + space + width > TILE.noteWidth) { lines += 1; used = width; }
    else used += (used > 0 ? space : 0) + width;
  }
  return lines;
}

export const size: CardSize<"links", LinksLayout> = ({ links }, room) => {
  if (links.length === 1) {
    return { form: "one", noteLines: 0, width: Math.min(ONE.widest, isNarrow(room) ? room : room / 2), height: ONE.height };
  }
  if (links.length <= TILE.most) {
    const notes = links.flatMap(({ note }) => (note ? [linesOf(note)] : []));
    const noteLines = notes.length ? Math.min(TILE.mostNoteLines, Math.max(TILE.fewestNoteLines, ...notes)) : 0;
    const all = links.length * TILE.width + (links.length - 1) * TILE.gap;
    return {
      form: "tiles", noteLines,
      width: Math.min(all, isNarrow(room) ? room : room - BESIDE_STRIP),
      height: noteLines ? TILE.aroundNote + noteLines * TILE.noteLine : TILE.plain,
    };
  }
  const shown = Math.min(links.length, ROWS.folded);
  return { form: "rows", noteLines: 0, width: Math.min(ROWS.width, room), height: shown * ROWS.row + (shown - 1) * ROWS.gap + (links.length > shown ? ROWS.gap + ROWS.more : 0) };
};
