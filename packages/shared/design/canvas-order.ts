import type { Design, DesignNode, DesignStyle } from "./design.ts";

interface Placed { x: number; y: number; h: number }

const heightOf = ({ h }: Placed) => Math.max(1, h);

function isBeside(a: Placed, b: Placed): boolean {
  const shared = Math.min(a.y + heightOf(a), b.y + heightOf(b)) - Math.max(a.y, b.y);
  return shared > Math.min(heightOf(a), heightOf(b)) / 2;
}

export function inCanvasOrder<Screen extends Placed>(screens: readonly Screen[]): Screen[] {
  const rows: Screen[][] = [];
  for (const screen of screens.toSorted((a, b) => a.y - b.y)) {
    const row = rows.find((one) => one.some((other) => isBeside(other, screen)));
    if (row) row.push(screen);
    else rows.push([screen]);
  }
  return rows.flatMap((row) => row.toSorted((a, b) => a.x - b.x));
}

const numberOr = (value: string | number | undefined, otherwise: number) => (typeof value === "number" ? value : otherwise);

export function inWrittenOrder({ screens, nodes }: Design): string[] {
  const placed = screens.map((id) => {
    const { left, top, width, height } = nodes[id]! as DesignNode & DesignStyle;
    const guessedHeight = numberOr(width, 0);
    return { id, x: numberOr(left, 0), y: numberOr(top, 0), h: numberOr(height, guessedHeight) };
  });
  return inCanvasOrder(placed).map(({ id }) => id);
}
