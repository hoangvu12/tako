import type { CanvasKit } from "canvaskit-wasm";
import { shadowsIn, type Shadow } from "./css/border.ts";
import { blurIn } from "./css/filter.ts";
import type { PlacedNode } from "./layout.ts";
import { turnOf } from "./turns.ts";
import type { DesignValues } from "./values.ts";

export type Reach = [left: number, top: number, right: number, bottom: number];

const SIGMAS_UNTIL_A_BLUR_IS_GONE = 3;
export const fadedAfter = (sigma: number) => sigma * SIGMAS_UNTIL_A_BLUR_IS_GONE;

const wider = ([left, top, right, bottom]: Reach, by: number): Reach => [left - by, top - by, right + by, bottom + by];

const together = (reaches: readonly Reach[]): Reach =>
  [0, 1, 2, 3].map((edge) => (edge < 2 ? Math.min : Math.max)(...reaches.map((reach) => reach[edge]!))) as Reach;

const aroundShadows = (shadows: readonly Shadow[]) => Math.max(0, ...shadows.map(({ x, y, blur, spread }) => Math.max(Math.abs(x), Math.abs(y)) + Math.abs(spread) + fadedAfter(blur / 2)));

export function reachBeforeOwnEffects(CK: CanvasKit, placed: PlacedNode, reachOfText: (text: PlacedNode) => Reach): Reach {
  const { node, xInScreen: x, yInScreen: y, w, h, children } = placed;
  const { boxShadow, textShadow, overflow } = node as DesignValues;
  if (node.type === "text") return wider(reachOfText(placed), textShadow ? aroundShadows(shadowsIn(textShadow)!) : 0);

  const own = wider([x, y, x + w, y + h], boxShadow ? aroundShadows(shadowsIn(boxShadow)!) : 0);
  if (overflow === "hidden") return own;
  return together([own, ...children.map((child): Reach => {
    const { filter } = child.node as DesignValues;
    const reach = wider(reachBeforeOwnEffects(CK, child, reachOfText), filter ? fadedAfter(blurIn(filter)!) : 0);
    const [left, top, right, bottom] = reach, turn = turnOf(CK, child);
    if (!turn) return reach;
    const corners = CK.Matrix.mapPoints(turn, [left, top, right, top, right, bottom, left, bottom]);
    const [across, down] = [0, 1].map((axis) => corners.filter((_, at) => at % 2 === axis)) as [number[], number[]];
    return [Math.min(...across), Math.min(...down), Math.max(...across), Math.max(...down)];
  })]);
}
