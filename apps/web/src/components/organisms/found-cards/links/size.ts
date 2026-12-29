import { isNarrow } from "@/components/organisms/found-cards/frame/layout";
import { textWidth } from "@/components/organisms/found-cards/frame/measure";
import type { CardLayout, CardSize } from "@/components/organisms/found-cards/view";
import type { Link } from "../../../../../../../packages/shared/cards/links";

export interface LinksLayout extends CardLayout {
  form: "one" | "tiles" | "rows";
  titleLines: number;
  noteLines: number;
  rowHeight: number;
}

export const ONE = { widest: 354, height: 72, besideWords: 82 };
export const TILE = { width: 240, gap: 10, plain: 187, aroundNote: 199, noteLine: 20, noteWidth: 212, fewestNoteLines: 2, mostNoteLines: 3, most: 3 };
export const ROWS = { width: 520, row: 64, gap: 8, more: 38, folded: 4, besideWords: 82 };
export const WORDS = { titleLine: 20, noteLine: 18, mostTitleLines: 3, mostNoteLines: 4 };
const PRICE = { narrowest: 36, around: 16 };
const BESIDE_STRIP = 82;
const TITLE = "500 14px", PRICE_FONT = "500 13px", ROW_NOTE = "13px";

function linesOf(text: string, room: number, font?: string): number {
  const space = textWidth(" ", font) ?? 0;
  let lines = 1, used = 0;
  for (const word of text.split(" ")) {
    const width = textWidth(word, font) ?? 0;
    if (used > 0 && used + space + width > room) { lines += 1; used = 0; }
    const broken = Math.max(0, Math.ceil(width / room) - 1);
    lines += broken;
    used += (used > 0 ? space : 0) + width - broken * room;
  }
  return lines;
}

const titleLinesOf = (link: Link, room: number) => link.written ? Math.min(WORDS.mostTitleLines, linesOf(link.written.title, room, TITLE)) : 1;
const besidePrice = ({ written }: Link) => written?.price ? Math.max(PRICE.narrowest, textWidth(written.price, PRICE_FONT) ?? 0) + PRICE.around : 0;

function linesBesidePicture(links: Link[], room: number): { titleLines: number; noteLines: number; taller: number } {
  const titleLines = Math.max(...links.map((link) => titleLinesOf(link, room - besidePrice(link))));
  const noteLines = Math.min(WORDS.mostNoteLines, Math.max(1, ...links.flatMap((link) => link.note ? [linesOf(link.note, room - besidePrice(link), ROW_NOTE)] : [])));
  return { titleLines, noteLines, taller: (titleLines - 1) * WORDS.titleLine + (noteLines - 1) * WORDS.noteLine };
}

export const size: CardSize<"links", LinksLayout> = ({ links }, room) => {
  if (links.length === 1) {
    const width = Math.min(ONE.widest, isNarrow(room) ? room : room / 2);
    const { taller, ...lines } = linesBesidePicture(links, width - ONE.besideWords);
    return { form: "one", ...lines, rowHeight: ONE.height + taller, width, height: ONE.height + taller };
  }
  if (links.length <= TILE.most) {
    const notes = links.flatMap(({ note }) => (note ? [linesOf(note, TILE.noteWidth)] : []));
    const noteLines = notes.length ? Math.min(TILE.mostNoteLines, Math.max(TILE.fewestNoteLines, ...notes)) : 0;
    const titleLines = Math.max(...links.map((link) => titleLinesOf(link, TILE.noteWidth)));
    const all = links.length * TILE.width + (links.length - 1) * TILE.gap;
    const height = (noteLines ? TILE.aroundNote + noteLines * TILE.noteLine : TILE.plain) + (titleLines - 1) * WORDS.titleLine;
    return { form: "tiles", titleLines, noteLines, rowHeight: height, width: Math.min(all, isNarrow(room) ? room : room - BESIDE_STRIP), height };
  }
  const width = Math.min(ROWS.width, room), shown = Math.min(links.length, ROWS.folded);
  const { taller, ...lines } = linesBesidePicture(links, width - ROWS.besideWords), rowHeight = ROWS.row + taller;
  return { form: "rows", ...lines, rowHeight, width, height: shown * rowHeight + (shown - 1) * ROWS.gap + (links.length > shown ? ROWS.gap + ROWS.more : 0) };
};
