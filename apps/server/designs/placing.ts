import type { Design, DesignNode } from "../../../packages/shared/design/design.ts";
import { layOut, type PlacedNode } from "../../../packages/shared/design-drawing/layout.ts";
import type { Texts } from "../../../packages/shared/design-drawing/text.ts";

export interface Size { w: number; h: number }

export const tenth = (length: number) => Math.round(length * 10) / 10;
export const sizeOf = ({ w, h }: Size) => `${tenth(w)} x ${tenth(h)}`;

export function placeOnCanvas(screen: DesignNode): { x: number; y: number } {
  const { left: x = 0, top: y = 0 } = screen as { left?: number; top?: number };
  return { x, y };
}

export const withAllIn = (part: PlacedNode, level = 0): { part: PlacedNode; level: number }[] =>
  [{ part, level }, ...part.children.flatMap((child) => withAllIn(child, level + 1))];

const holds = (design: Design, id: string, wanted: string): boolean =>
  id === wanted || (design.nodes[id]!.children ?? []).some((child) => holds(design, child, wanted));

export const screenWith = (design: Design, id: string): string | undefined => design.screens.find((screen) => holds(design, screen, id));

export function pathTo(design: Design, id: string, part: PlacedNode): [...PlacedNode[], PlacedNode] {
  const child = part.children.find(({ node }) => holds(design, node.id, id));
  return child ? [part, ...pathTo(design, id, child)] : [part];
}

export type WhilePlaced = <T>(design: Design, screen: string, use: (placed: PlacedNode) => T) => T;

export const createWhilePlaced = (texts: Texts): WhilePlaced => (design, screen, use) => {
  try {
    return use(layOut(design, screen, texts.measure));
  } finally {
    texts.freeParagraphs();
  }
};
