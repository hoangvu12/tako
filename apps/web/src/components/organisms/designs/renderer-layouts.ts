import type { Design, DesignNode } from "../../../../../../packages/shared/design/design";
import { layOut, type PlacedNode } from "../../../../../../packages/shared/design-drawing/layout";
import { nodesOf, sameNode } from "../../../../../../packages/shared/design-drawing/screens";
import type { Texts } from "../../../../../../packages/shared/design-drawing/text";

export type PlaceNodes = (design: Design, screen: string) => PlacedNode;

const differsAtMostInOpacity = (a: DesignNode, b: DesignNode): boolean => a === b || sameNode({ ...a, opacity: 1 }, { ...b, opacity: 1 });

const withNodesOf = (design: Design, placed: PlacedNode): PlacedNode =>
  ({ ...placed, node: design.nodes[placed.node.id]!, children: placed.children.map((child) => withNodesOf(design, child)) });

export function createLayouts(texts: Texts): { of: PlaceNodes; forget(): void } {
  const known = new Map<string, { nodes: DesignNode[]; placed: PlacedNode }>();
  return {
    of(design, screen) {
      const name = `${design.id}/${screen}`, nodes = nodesOf(design, screen), last = known.get(name);
      if (last?.nodes.length === nodes.length && last.nodes.every((node, i) => differsAtMostInOpacity(node, nodes[i]!))) return withNodesOf(design, last.placed);
      const placed = layOut(design, screen, texts.measure);
      known.set(name, { nodes, placed });
      return placed;
    },
    forget: () => known.clear(),
  };
}
