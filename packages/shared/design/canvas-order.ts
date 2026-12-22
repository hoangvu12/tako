import type { Design } from "./design.ts";
import type { DesignProperty } from "./properties.ts";
import { cssValue } from "./values.ts";
import { usesVariables, withVariables } from "./variables.ts";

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

export function inWrittenOrder({ screens, nodes, variables = {} }: Design): string[] {
  const placed = screens.map((id) => {
    const pixels = (property: DesignProperty): number => {
      const value = nodes[id]![property], plain = usesVariables(value) ? cssValue(property, withVariables(value, variables)) : value;
      return typeof plain === "number" ? plain : 0;
    };
    const guessedHeight = pixels("width");
    return { id, x: pixels("left"), y: pixels("top"), h: pixels("height") || guessedHeight };
  });
  return inCanvasOrder(placed).map(({ id }) => id);
}
