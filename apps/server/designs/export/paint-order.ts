import type { DesignNode } from "../../../../packages/shared/design/design.ts";
import type { Declaration } from "../../../../packages/shared/design-drawing/css/declarations.ts";
import type { PlacedNode } from "../../../../packages/shared/design-drawing/layout.ts";
import type { Reach } from "../../../../packages/shared/design-drawing/reach.ts";
import type { DesignValues } from "../../../../packages/shared/design-drawing/values.ts";

export type ReachOf = (placed: PlacedNode) => Reach;

const lookOf = ({ node }: PlacedNode) => node as DesignValues;
const overlap = ([left, top, right, bottom]: Reach, [l, t, r, b]: Reach) => left < r && l < right && top < b && t < bottom;

/**
 * A Design draws what comes later over what came before. A browser draws whatever is positioned, see-through, turned or blurred
 * over its plain neighbours, also later ones. This finds the few nodes that need a word more in CSS to come out as in the Design.
 */
export function inPaintOrder(screen: PlacedNode, reachOf: ReachOf): ReadonlyMap<DesignNode, Declaration[]> {
  const more = new Map<DesignNode, Declaration[]>();

  function raisedIn(placed: PlacedNode): Reach[] | "all of it" {
    const { position, opacity = 1, transform, filter, backdropFilter, zIndex } = lookOf(placed);
    const raised: Reach[] = [];
    for (const child of placed.children) {
      const inside = raisedIn(child);
      if (lookOf(child).zIndex) continue;
      const reach = reachOf(child);
      if (inside === "all of it") raised.push(reach);
      else if (raised.some((before) => overlap(before, reach))) {
        more.set(child.node, [["position", "relative"]]);
        raised.push(reach);
      } else raised.push(...inside);
    }
    const own: Declaration[] = [];
    if (!position && placed.children.some((child) => lookOf(child).position === "absolute")) own.push(["position", "relative"]);
    if (placed.children.some((child) => lookOf(child).zIndex)) own.push(["isolation", "isolate"]);
    if (own.length) more.set(placed.node, own);
    return own.length || position || opacity < 1 || transform || filter || backdropFilter || zIndex !== undefined ? "all of it" : raised;
  }

  raisedIn(screen);
  return more;
}
