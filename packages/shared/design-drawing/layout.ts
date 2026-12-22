import { AlignItems, FlexDirection, JustifyContent, Style, TaffyTree, type AvailableSpace, type Size, type StylePropertyValues } from "taffy-layout/wasm";
import type { Design, DesignNode } from "../design/design.ts";
import type { DesignProperty } from "../design/properties.ts";
import { measureMedia, mediaStyle } from "./media.ts";
import { sides, type DesignValues } from "./values.ts";

export interface PlacedNode {
  node: DesignNode;
  xInScreen: number;
  yInScreen: number;
  w: number;
  h: number;
  children: PlacedNode[];
}

export type MeasureText = (node: DesignNode, known: Size<number | undefined>, available: Size<AvailableSpace>) => Size<number>;

const DIRECTION = { row: FlexDirection.Row, column: FlexDirection.Column };
const JUSTIFY = {
  "flex-start": JustifyContent.FlexStart, center: JustifyContent.Center, "flex-end": JustifyContent.FlexEnd,
  "space-between": JustifyContent.SpaceBetween, "space-around": JustifyContent.SpaceAround, "space-evenly": JustifyContent.SpaceEvenly,
};
const ALIGN = { stretch: AlignItems.Stretch, "flex-start": AlignItems.FlexStart, center: AlignItems.Center, "flex-end": AlignItems.FlexEnd };

const LAYOUT: { [Property in DesignProperty]?: (value: NonNullable<DesignValues[Property]>) => Partial<StylePropertyValues> } = {
  width: (width) => ({ width }),
  height: (height) => ({ height }),
  flexDirection: (value) => ({ flexDirection: DIRECTION[value] }),
  justifyContent: (value) => ({ justifyContent: JUSTIFY[value] }),
  alignItems: (value) => ({ alignItems: ALIGN[value] }),
  flexGrow: (flexGrow) => ({ flexGrow }),
  gap: (gap) => ({ columnGap: gap, rowGap: gap }),
  padding: (padding) => ({ padding: sides(padding) }),
};

function styleOf(node: DesignNode): Style {
  const setters = LAYOUT as Record<string, ((value: unknown) => Partial<StylePropertyValues>) | undefined>;
  return new Style(Object.assign(mediaStyle(node), ...Object.entries(node).map(([name, value]) => setters[name]?.(value))));
}

export function layOut(design: Design, screen: string, measureText: MeasureText): PlacedNode {
  const tree = new TaffyTree();
  const ids = new Map<DesignNode, bigint>();
  const childrenOf = (node: DesignNode) => (node.children ?? []).map((id) => design.nodes[id]!);

  function add(node: DesignNode): bigint {
    const children = childrenOf(node).map(add);
    const style = styleOf(node);
    const id = node.type === "frame" ? tree.newWithChildren(style, children) : tree.newLeafWithContext(style, node);
    style.free();
    ids.set(node, id);
    return id;
  }

  function place(node: DesignNode, left: number, top: number): PlacedNode {
    const layout = tree.getLayout(ids.get(node)!);
    const { x, y, width: w, height: h } = layout;
    layout.free();
    return { node, xInScreen: left + x, yInScreen: top + y, w, h, children: childrenOf(node).map((child) => place(child, left + x, top + y)) };
  }

  try {
    tree.disableRounding();
    const root = design.nodes[screen]!;
    tree.computeLayoutWithMeasure(add(root), { width: "max-content", height: "max-content" }, (known, available, _id, node: DesignNode | undefined, style) => {
      style.free();
      if (!node) return { width: known.width ?? 0, height: known.height ?? 0 };
      return node.type === "text" ? measureText(node, known, available) : measureMedia(node, known);
    });
    return place(root, 0, 0);
  } finally {
    tree.free();
  }
}
