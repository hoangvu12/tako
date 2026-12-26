export type CountLayout = "single" | "pair" | "strip" | "rows";

export const layoutByCount = (count: number): CountLayout => count === 1 ? "single" : count === 2 ? "pair" : count <= 8 ? "strip" : "rows";

export const ordinaryWidth = (room: number): number => Math.max(0, Math.floor(Math.min(room * 0.8, 560, room - 82)));

export const PAIR_GAP = 12;

export function pairColumn(width: number): number {
  return width >= 400 ? 156 : Math.max(0, Math.floor(Math.min(179, (width - PAIR_GAP) / 2)));
}
