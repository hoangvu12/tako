import type { DetailedLayoutInfo, StylePropertyValues } from "taffy-layout/wasm";
import type { DesignNode } from "../design/design.ts";
import { four, lengthsIn, pixelsOf, split, type Length, type LengthOrAuto } from "./css/lengths.ts";
import type { DesignValues } from "./values.ts";

export interface LaidOutBox { x: number; y: number; w: number; h: number; borders: number; paddings: number }

/** A Screen with its layout, which can be laid out again with other styles. */
export interface LayoutTree {
  screen: DesignNode;
  childrenOf(node: DesignNode): DesignNode[];
  boxOf(node: DesignNode): LaidOutBox;
  gridOf(node: DesignNode): DetailedLayoutInfo;
  widthForContent(node: DesignNode, content: "min-content" | "max-content"): number;
  restyle(node: DesignNode, change: Partial<StylePropertyValues>): void;
  layOut(): void;
}

const MOST_ROUNDS = 5;
const isClose = (one: number, other: number) => Math.abs(one - other) < 0.01;
const isAuto = (length: LengthOrAuto | undefined) => length === undefined || length === "auto";
const pixels = (length: LengthOrAuto | undefined, whole: number) => (isAuto(length) ? 0 : pixelsOf(length as Length, whole));

export function ratioOf(value: number | string): number {
  const [across, down = 1] = split(String(value), "/").map(Number);
  return across! / down;
}

function sideMargins({ margin = 0 }: DesignValues): [left: LengthOrAuto, right: LengthOrAuto] {
  const [, right, , left] = four(lengthsIn(String(margin), 4, { percent: true, auto: true, negative: true })!);
  return [left, right];
}

function isAsWideAsItsContent(node: DesignNode, parent: DesignNode): boolean {
  const { width, height, aspectRatio, position, left, right, alignSelf, justifySelf } = node as DesignValues;
  const { display, flexDirection, alignItems, justifyItems } = parent as DesignValues;
  if (!node.children?.length || node.type === "text" || !isAuto(width) || (aspectRatio !== undefined && !isAuto(height))) return false;
  if (position === "absolute") return isAuto(left) || isAuto(right);
  if (display !== "grid" && flexDirection !== "column") return false;
  const across = display === "grid" ? justifySelf ?? justifyItems : alignSelf ?? alignItems;
  return (across !== undefined && across !== "stretch") || sideMargins(node as DesignValues).includes("auto");
}

function roomFor({ childrenOf, boxOf, gridOf }: LayoutTree, node: DesignNode, parent: DesignNode): number {
  const { position, left, right } = node as DesignValues;
  const { w, borders, paddings } = boxOf(parent);
  const [marginLeft, marginRight] = sideMargins(node as DesignValues);
  const besidesMargins = (room: number) => room - pixels(marginLeft, room) - pixels(marginRight, room);
  if (position === "absolute") return besidesMargins(w - borders) - pixels(left, w - borders) - pixels(right, w - borders);
  const grid = gridOf(parent);
  if (!grid) return besidesMargins(w - borders - paddings);
  const item = childrenOf(parent).filter((child) => (child as DesignValues).position !== "absolute").indexOf(node);
  const { columnStart, columnEnd } = grid.items[item]!;
  return besidesMargins(grid.columns.positions[columnEnd - 2]!.end - grid.columns.positions[columnStart - 1]!.start);
}

/** taffy-layout 4.1.1 gives a row that is as wide as its content the width of its items before they shrink or meet their `maxWidth`. */
function fitWidths(tree: LayoutTree): void {
  const { screen, childrenOf, boxOf, widthForContent, restyle } = tree;
  const widest = new Map<DesignNode, number>();
  function measure(parent: DesignNode): void {
    for (const node of childrenOf(parent)) {
      measure(node);
      if (isAsWideAsItsContent(node, parent)) widest.set(node, widthForContent(node, "max-content"));
    }
  }
  function fit(node: DesignNode, parent: DesignNode, most: number): boolean {
    widest.delete(node);
    const { w } = boxOf(node), room = roomFor(tree, node, parent);
    if (isClose(w, Math.min(most, room))) return false;
    restyle(node, { width: most > room ? Math.min(most, Math.max(room, widthForContent(node, "min-content"))) : most });
    return true;
  }
  const fitChildren = (parent: DesignNode): boolean => childrenOf(parent)
    .map((node) => (widest.has(node) && fit(node, parent, widest.get(node)!)) || fitChildren(node)).some(Boolean);

  measure(screen);
  tree.layOut();
  if (widest.size) while (fitChildren(screen)) tree.layOut();
}

/** taffy-layout 4.1.1 reads the height of a flex item from `aspectRatio` before it grows or shrinks the item, not after. */
function keepRatios({ screen, childrenOf, boxOf, restyle, layOut }: LayoutTree): void {
  const everyFrame = (node: DesignNode): DesignNode[] => [node, ...childrenOf(node).flatMap(everyFrame)];
  const isARow = ({ display = "flex", flexDirection = "row" }: DesignValues) => display === "flex" && flexDirection === "row";
  const items = everyFrame(screen).filter((node) => isARow(node as DesignValues)).flatMap((parent) => childrenOf(parent).flatMap((node) => {
    const { aspectRatio, height, minHeight, maxHeight } = node as DesignValues;
    return aspectRatio !== undefined && isAuto(height) && minHeight === undefined && maxHeight === undefined ? [{ node, parent, ratio: ratioOf(aspectRatio) }] : [];
  }));
  const heights = new Map<DesignNode, number>();
  for (let round = 0; round < MOST_ROUNDS; round += 1) {
    const wrong = items.map(({ node, ratio }) => ({ node, height: boxOf(node).w / ratio })).filter(({ node, height }) => !isClose(heights.get(node) ?? boxOf(node).h, height));
    if (!wrong.length) break;
    for (const { node, height } of wrong) {
      heights.set(node, height);
      restyle(node, { aspectRatio: undefined, minHeight: height });
    }
    layOut();
  }
  const stretched = items.filter(({ node, parent }) =>
    boxOf(parent).h < (heights.get(node) ?? 0) && ((node as DesignValues).alignSelf ?? (parent as DesignValues).alignItems ?? "stretch") === "stretch");
  if (!stretched.length) return;
  for (const { node, ratio } of stretched) restyle(node, { aspectRatio: ratio, minHeight: undefined });
  layOut();
}

export function layOutAsBrowsersDo(tree: LayoutTree): void {
  fitWidths(tree);
  keepRatios(tree);
}
