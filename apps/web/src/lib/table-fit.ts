export const COLUMN_MIN_CHARS = 4;
export const COLUMN_MAX_CHARS = 12;
export const CHAR_PX = 7.5;
const SAMPLE_ROWS = 100;

/** The browser gives every column at least this and shares the rest of the row by how much each column has to say. */
export function columnMinimums(header: readonly string[], rows: readonly (readonly string[])[], besideTitle = 0): number[] {
  const floor = (texts: readonly string[]) => {
    const longest = longestOf(texts.flatMap((text) => text.split(/\s+/)));
    return Math.min(COLUMN_MAX_CHARS, Math.max(COLUMN_MIN_CHARS, longest)) * CHAR_PX;
  };
  return header.map((title, index) => Math.round(Math.max(floor([title]) + besideTitle, floor(columnTexts(rows, index)))));
}

const longestOf = (texts: readonly string[]) => texts.reduce((longest, text) => Math.max(longest, [...text].length), 0);
const columnTexts = (rows: readonly (readonly string[])[], index: number) => rows.slice(0, SAMPLE_ROWS).map((row) => row[index] ?? "");

export const CELL_PADDING_PX = 28;
const ROOMY_COLUMN_PX = 96;
const ROOMY_PADDING_PX = 40;

export function unwrappedWidth(header: readonly string[], rows: readonly (readonly string[])[], besideTitle: number): number {
  return header.reduce((sum, title, index) => sum + Math.max(ROOMY_COLUMN_PX,
    ROOMY_PADDING_PX + CHAR_PX * longestOf(columnTexts(rows, index).flatMap((text) => text.split("\n"))),
    ROOMY_PADDING_PX + CHAR_PX * [...title].length + besideTitle), 0);
}

export function fitsColumns({ wrap, virtual, minimums = [], available = null }: {
  wrap: boolean; virtual: boolean; minimums?: readonly number[]; available?: number | null;
}): boolean {
  if (!wrap || virtual) return false;
  return available === null || minimums.reduce((sum, width) => sum + width + CELL_PADDING_PX, 0) <= available;
}
