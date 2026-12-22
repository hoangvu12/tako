import {
  AlignContent, AlignItems, AlignSelf, Display, FlexDirection, FlexWrap, GridAutoFlow, JustifyContent, Overflow, Position, Style, TaffyTree,
  type AvailableSpace, type Rect, type Size, type StylePropertyValues, type TrackSizingFunction,
} from "taffy-layout/wasm";
import type { Design, DesignNode } from "../design/design.ts";
import type { DesignProperty } from "../design/properties.ts";
import { borderIn } from "./css/border.ts";
import { gridSpanIn, tracksIn } from "./css/grid.ts";
import { four, lengthsIn, split, type Length, type LengthOrAuto } from "./css/lengths.ts";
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
const CLIPPED = { overflow: { x: Overflow.Hidden, y: Overflow.Hidden } };

function sides(value: number | string): Rect<LengthOrAuto> {
  const [top, right, bottom, left] = four(lengthsIn(String(value), 4, { percent: true, auto: true, negative: true })!);
  return { top, right, bottom, left };
}

function ratioOf(value: number | string): number {
  const [across, down = 1] = split(String(value), "/").map(Number);
  return across! / down;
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
  aspectRatio: (ratio) => ({ aspectRatio: ratioOf(ratio) }),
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
  overflow: (value) => (value === "hidden" ? CLIPPED : {}),
  border: (border) => ({ border: sides(widthOf(border)) as Rect<Length> }),
  borderTop: (border) => ({ borderTop: widthOf(border) }),
  borderRight: (border) => ({ borderRight: widthOf(border) }),
  borderBottom: (border) => ({ borderBottom: widthOf(border) }),
  borderLeft: (border) => ({ borderLeft: widthOf(border) }),
  lineClamp: () => CLIPPED,
};

function placeOf({ position, left = "auto", top = "auto", right = "auto", bottom = "auto" }: DesignValues): Partial<StylePropertyValues> {
  if (!position) return { position: Position.Relative };
  return { position: position === "absolute" ? Position.Absolute : Position.Relative, inset: { left, top, right, bottom } };
}

function styleOf(node: DesignNode, isScreen: boolean, change: Partial<StylePropertyValues> = {}): Style {
  const setters = LAYOUT as Record<string, ((value: unknown) => Partial<StylePropertyValues>) | undefined>;
  return new Style(Object.assign(placeOf(isScreen ? {} : node as DesignValues), ...Object.entries(node).map(([name, value]) => setters[name]?.(value)), change));
}

const isInLines = ({ display = "flex", flexDirection = "row" }: DesignValues) => display === "flex" && flexDirection === "row";

export function layOut(design: Design, screen: string, measureText: MeasureText): PlacedNode {
  const tree = new TaffyTree();
  const ids = new Map<DesignNode, bigint>();
  const childrenOf = (node: DesignNode) => (node.type === "text" ? [] : node.children ?? []).map((id) => design.nodes[id]!);

  function add(node: DesignNode): bigint {
    const children = childrenOf(node).map(add);
    const style = styleOf(node, node === design.nodes[screen]);
    const id = node.type === "text" ? tree.newLeafWithContext(style, node) : tree.newWithChildren(style, children);
    style.free();
    ids.set(node, id);
    return id;
  }

  function boxOf(node: DesignNode): { x: number; y: number; w: number; h: number } {
    const layout = tree.getLayout(ids.get(node)!);
    const { x, y, width: w, height: h } = layout;
    layout.free();
    return { x, y, w, h };
  }

  function setStyle(node: DesignNode, change?: Partial<StylePropertyValues>): void {
    const style = styleOf(node, false, change);
    tree.setStyle(ids.get(node)!, style);
    style.free();
  }

  /** taffy-layout 4.1.1 reads the height of a flex item from `aspectRatio` before it grows or shrinks the item, not after. */
  function keepRatios(compute: () => void): void {
    const wrong = [...ids.keys()].filter((node) => isInLines(node as DesignValues)).flatMap((parent) => childrenOf(parent).flatMap((node) => {
      const { aspectRatio, height = "auto", minHeight, maxHeight } = node as DesignValues;
      if (aspectRatio === undefined || height !== "auto" || minHeight !== undefined || maxHeight !== undefined) return [];
      const { w, h } = boxOf(node), wanted = w / ratioOf(aspectRatio);
      return Math.abs(h - wanted) > 0.01 ? [{ node, parent, wanted }] : [];
    }));
    if (!wrong.length) return;
    for (const { node, wanted } of wrong) setStyle(node, { aspectRatio: undefined, minHeight: wanted });
    compute();
    const stretched = wrong.filter(({ node, parent, wanted }) =>
      boxOf(parent).h < wanted && ((node as DesignValues).alignSelf ?? (parent as DesignValues).alignItems ?? "stretch") === "stretch");
    if (!stretched.length) return;
    for (const { node } of stretched) setStyle(node);
    compute();
  }

  function place(node: DesignNode, left: number, top: number): PlacedNode {
    const { x, y, w, h } = boxOf(node);
    return { node, xInScreen: left + x, yInScreen: top + y, w, h, children: childrenOf(node).map((child) => place(child, left + x, top + y)) };
  }

  try {
    tree.disableRounding();
    const root = design.nodes[screen]!, rootId = add(root);
    const compute = () => tree.computeLayoutWithMeasure(rootId, { width: "max-content", height: "max-content" }, (known, available, _id, node: DesignNode | undefined, style) => {
      style.free();
      return node ? measureText(design, node, known, available) : { width: known.width ?? 0, height: known.height ?? 0 };
    });
    compute();
    keepRatios(compute);
    return place(root, 0, 0);
  } finally {
    tree.free();
  }
}
