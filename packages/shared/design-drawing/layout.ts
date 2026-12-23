import {
  AlignContent, AlignItems, AlignSelf, Display, FlexDirection, FlexWrap, GridAutoFlow, JustifyContent, Overflow, Position, Style, TaffyTree,
  type AvailableSpace, type Rect, type Size, type StylePropertyValues, type TrackSizingFunction,
} from "taffy-layout/wasm";
import type { Design, DesignNode } from "../design/design.ts";
import type { DesignProperty } from "../design/properties.ts";
import { layOutAsBrowsersDo, type LaidOutBox } from "./corrections.ts";
import { borderIn } from "./css/border.ts";
import { gridSpanIn, tracksIn } from "./css/grid.ts";
import { four, lengthsIn, ratioIn, type Length, type LengthOrAuto } from "./css/lengths.ts";
import { measureMedia, mediaStyle } from "./media-size.ts";
import type { DesignValues } from "./values.ts";

export interface PlacedNode {
  node: DesignNode;
  xInScreen: number;
  yInScreen: number;
  w: number;
  h: number;
  children: PlacedNode[];
}

export type MeasureText = (design: Design, node: DesignNode, known: Size<number | undefined>, available: Size<AvailableSpace>) => Size<number>;

const ALONG = {
  "flex-start": JustifyContent.FlexStart, center: JustifyContent.Center, "flex-end": JustifyContent.FlexEnd,
  "space-between": JustifyContent.SpaceBetween, "space-around": JustifyContent.SpaceAround, "space-evenly": JustifyContent.SpaceEvenly,
};
const LINES = {
  stretch: AlignContent.Stretch, "flex-start": AlignContent.FlexStart, center: AlignContent.Center, "flex-end": AlignContent.FlexEnd,
  "space-between": AlignContent.SpaceBetween, "space-around": AlignContent.SpaceAround, "space-evenly": AlignContent.SpaceEvenly,
};
const ACROSS = { stretch: AlignItems.Stretch, "flex-start": AlignItems.FlexStart, center: AlignItems.Center, "flex-end": AlignItems.FlexEnd };
const ITSELF = { stretch: AlignSelf.Stretch, "flex-start": AlignSelf.FlexStart, center: AlignSelf.Center, "flex-end": AlignSelf.FlexEnd };
const FLOW = { row: GridAutoFlow.Row, column: GridAutoFlow.Column, "row dense": GridAutoFlow.RowDense, "column dense": GridAutoFlow.ColumnDense };

function sides(value: number | string): Rect<LengthOrAuto> {
  const [top, right, bottom, left] = four(lengthsIn(String(value), 4, { percent: true, auto: true, negative: true })!);
  return { top, right, bottom, left };
}

const widthOf = (border: string) => borderIn(border)!.width;
const autoTracks = (value: string) => tracksIn(value) as TrackSizingFunction[];

const LAYOUT: { [Property in DesignProperty]?: (value: NonNullable<DesignValues[Property]>) => Partial<StylePropertyValues> } = {
  width: (width) => ({ width }),
  height: (height) => ({ height }),
  minWidth: (minWidth) => ({ minWidth }),
  minHeight: (minHeight) => ({ minHeight }),
  maxWidth: (maxWidth) => ({ maxWidth }),
  maxHeight: (maxHeight) => ({ maxHeight }),
  aspectRatio: (ratio) => ({ aspectRatio: ratioIn(String(ratio)) }),
  margin: (margin) => ({ margin: sides(margin) }),
  flexGrow: (flexGrow) => ({ flexGrow }),
  flexShrink: (flexShrink) => ({ flexShrink }),
  flexBasis: (flexBasis) => ({ flexBasis }),
  alignSelf: (value) => ({ alignSelf: ITSELF[value] }),
  justifySelf: (value) => ({ justifySelf: ITSELF[value] }),
  gridColumn: (value) => ({ gridColumn: gridSpanIn(String(value))! }),
  gridRow: (value) => ({ gridRow: gridSpanIn(String(value))! }),
  display: (value) => ({ display: value === "grid" ? Display.Grid : Display.Flex }),
  flexDirection: (value) => ({ flexDirection: value === "column" ? FlexDirection.Column : FlexDirection.Row }),
  flexWrap: (value) => ({ flexWrap: value === "wrap" ? FlexWrap.Wrap : FlexWrap.NoWrap }),
  justifyContent: (value) => ({ justifyContent: ALONG[value] }),
  alignItems: (value) => ({ alignItems: ACROSS[value] }),
  alignContent: (value) => ({ alignContent: LINES[value] }),
  justifyItems: (value) => ({ justifyItems: ACROSS[value] }),
  gridTemplateColumns: (value) => ({ gridTemplateColumns: tracksIn(value)! }),
  gridTemplateRows: (value) => ({ gridTemplateRows: tracksIn(value)! }),
  gridAutoColumns: (value) => ({ gridAutoColumns: autoTracks(value) }),
  gridAutoRows: (value) => ({ gridAutoRows: autoTracks(value) }),
  gridAutoFlow: (value) => ({ gridAutoFlow: FLOW[value] }),
  gap(value) {
    const [rowGap, columnGap = rowGap] = lengthsIn(String(value), 2, { percent: true }) as Length[];
    return { rowGap, columnGap };
  },
  padding: (padding) => ({ padding: sides(padding) as Rect<Length> }),
  border: (border) => ({ border: sides(widthOf(border)) as Rect<Length> }),
  borderTop: (border) => ({ borderTop: widthOf(border) }),
  borderRight: (border) => ({ borderRight: widthOf(border) }),
  borderBottom: (border) => ({ borderBottom: widthOf(border) }),
  borderLeft: (border) => ({ borderLeft: widthOf(border) }),
};

function placeOf({ position, left = "auto", top = "auto", right = "auto", bottom = "auto" }: DesignValues): Partial<StylePropertyValues> {
  if (!position) return { position: Position.Relative };
  return { position: position === "absolute" ? Position.Absolute : Position.Relative, inset: { left, top, right, bottom } };
}

/** taffy-layout 4.1.1 leaves `maxWidth` out of the parent's width when `overflow` is hidden. A smallest size of 0 means the same and keeps it. */
function cutOff({ overflow, lineClamp, maxWidth }: DesignValues): Partial<StylePropertyValues> {
  if (overflow !== "hidden" && lineClamp === undefined) return {};
  return maxWidth === undefined ? { overflow: { x: Overflow.Hidden, y: Overflow.Hidden } } : { minWidth: 0, minHeight: 0 };
}

function styleOf(node: DesignNode, parent: DesignNode | undefined, change: Partial<StylePropertyValues> = {}): Style {
  const setters = LAYOUT as Record<string, ((value: unknown) => Partial<StylePropertyValues>) | undefined>;
  return new Style(Object.assign(
    cutOff(node as DesignValues),
    placeOf(parent ? node as DesignValues : {}),
    ...Object.entries(node).map(([name, value]) => setters[name]?.(value)),
    mediaStyle(node, (parent ?? {}) as DesignValues),
    change,
  ));
}

/** taffy-layout 4.1.1 makes a box without children at least as high as its `aspectRatio` asks, whatever its own height. One that takes no room is enough. */
function childForARatio(tree: TaffyTree): bigint {
  const style = new Style({ position: Position.Absolute });
  const child = tree.newLeaf(style);
  style.free();
  return child;
}

export function layOut(design: Design, screen: string, measureText: MeasureText): PlacedNode {
  const tree = new TaffyTree();
  const root = design.nodes[screen]!;
  const ids = new Map<DesignNode, bigint>();
  const parents = new Map<DesignNode, DesignNode>();
  const changes = new Map<DesignNode, Partial<StylePropertyValues>>();
  const childrenOf = (node: DesignNode) => (node.type === "text" ? [] : node.children ?? []).map((id) => design.nodes[id]!);

  function add(node: DesignNode, parent?: DesignNode): void {
    const children = childrenOf(node);
    for (const child of children) add(child, node);
    const style = styleOf(node, parent);
    if (parent) parents.set(node, parent);
    const inside = children.length || !("aspectRatio" in node) ? children.map((child) => ids.get(child)!) : [childForARatio(tree)];
    ids.set(node, node.type === "frame" ? tree.newWithChildren(style, inside) : tree.newLeafWithContext(style, node));
    style.free();
  }

  function boxOf(node: DesignNode): LaidOutBox {
    const layout = tree.getLayout(ids.get(node)!);
    const { x, y, width: w, height: h, borderLeft, borderRight, paddingLeft, paddingRight } = layout;
    layout.free();
    return { x, y, w, h, borders: borderLeft + borderRight, paddings: paddingLeft + paddingRight };
  }

  const compute = (node: DesignNode, width: AvailableSpace) => tree.computeLayoutWithMeasure(ids.get(node)!, { width, height: "max-content" }, (known, available, _id, node: DesignNode | undefined, style) => {
    style.free();
    if (!node) return { width: known.width ?? 0, height: known.height ?? 0 };
    return node.type === "text" ? measureText(design, node, known, available) : measureMedia(node, parents.get(node) as DesignValues, known, available);
  });

  function place(node: DesignNode, left: number, top: number): PlacedNode {
    const { x, y, w, h } = boxOf(node);
    return { node, xInScreen: left + x, yInScreen: top + y, w, h, children: childrenOf(node).map((child) => place(child, left + x, top + y)) };
  }

  try {
    tree.disableRounding();
    add(root);
    layOutAsBrowsersDo({
      screen: root,
      childrenOf,
      boxOf,
      gridOf: (node) => tree.detailedLayoutInfo(ids.get(node)!),
      widthForContent(node, content) {
        compute(node, content);
        return boxOf(node).w;
      },
      restyle(node, change) {
        changes.set(node, { ...changes.get(node), ...change });
        const style = styleOf(node, parents.get(node), changes.get(node));
        tree.setStyle(ids.get(node)!, style);
        style.free();
      },
      layOut: () => compute(root, "max-content"),
    });
    return place(root, 0, 0);
  } finally {
    tree.free();
  }
}
