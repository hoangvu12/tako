export type CountLayout = "single" | "pair" | "strip" | "rows";

export const layoutByCount = (count: number): CountLayout => count === 1 ? "single" : count === 2 ? "pair" : count <= 8 ? "strip" : "rows";

export const isNarrow = (room: number): boolean => room < 480;

export const ordinaryWidth = (room: number): number => isNarrow(room) ? room : Math.floor(Math.min(room * 0.8, 560));

export const PAIR_GAP = 12;

export const LIST_ROWS = { width: 440, top: 4, row: 64, more: 52, folded: 5 };

export function pairColumn(width: number): number {
  return width >= 400 ? 156 : Math.max(0, Math.floor(Math.min(179, (width - PAIR_GAP) / 2)));
}
