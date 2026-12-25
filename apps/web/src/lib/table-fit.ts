export const COLUMN_MIN_CHARS = 4;
export const COLUMN_MAX_CHARS = 12;
export const CHAR_PX = 7.5;
const SAMPLE_ROWS = 100;

/** How narrow each column may get before its words break: its longest word, kept within bounds, in px. The browser
 * gives every column at least this and shares the rest of the row by how much each column has to say. */
export function columnMinimums(header: readonly string[], rows: readonly (readonly string[])[]): number[] {
  return header.map((title, index) => {
    let longest = 0;
    for (const text of [title, ...rows.slice(0, SAMPLE_ROWS).map((row) => row[index] ?? "")]) {
      for (const word of text.split(/\s+/)) longest = Math.max(longest, [...word].length);
    }
    return Math.round(Math.min(COLUMN_MAX_CHARS, Math.max(COLUMN_MIN_CHARS, longest)) * CHAR_PX);
  });
}

export const CELL_PADDING_PX = 28;

export function fitsColumns({ wrap, virtual, minimums = [], available = null }: {
  wrap: boolean; virtual: boolean; minimums?: readonly number[]; available?: number | null;
}): boolean {
  if (!wrap || virtual) return false;
  return available === null || minimums.reduce((sum, width) => sum + width + CELL_PADDING_PX, 0) <= available;
}
