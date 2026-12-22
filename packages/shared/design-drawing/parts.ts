import type { CanvasKit } from "canvaskit-wasm";
import type { Design, DesignNode } from "../design/design.ts";
import { zIndexOf } from "./drawing.ts";
import { layOut, type PlacedNode } from "./layout.ts";
import type { Texts } from "./text.ts";
import { turnOf } from "./turns.ts";
import type { DesignValues } from "./values.ts";

export interface Point { x: number; y: number }

export interface SeenPart {
  node: DesignNode;
  /** On the Canvas, after its own `transform` and those around it. */
  corners: Point[];
  cutsOff: boolean;
  /** Back to front. */
  children: SeenPart[];
}

export function partsOf(CK: CanvasKit, texts: Texts, design: Design, screen: string): SeenPart {
  const { Matrix } = CK;

  function see(placed: PlacedNode, around: number[]): SeenPart {
    const { node, xInScreen: x, yInScreen: y, w, h, children } = placed;
    const turn = turnOf(CK, placed), matrix = turn ? Matrix.multiply(around, turn) : around;
    const corner = (left: number, top: number): Point => {
      const [onCanvasX, onCanvasY] = Matrix.mapPoints(matrix, [left, top]);
      return { x: onCanvasX!, y: onCanvasY! };
    };
    return {
      node,
      corners: [corner(x, y), corner(x + w, y), corner(x + w, y + h), corner(x, y + h)],
      cutsOff: node.id === screen || (node as DesignValues).overflow === "hidden",
      children: children.filter((child) => (child.node as DesignValues).opacity !== 0).toSorted((a, b) => zIndexOf(a) - zIndexOf(b)).map((child) => see(child, matrix)),
    };
  }

  try {
    const placed = layOut(design, screen, texts.measure);
    const { left = 0, top = 0 } = placed.node as { left?: number; top?: number };
    return see(placed, Matrix.translated(left, top));
  } finally {
    texts.freeParagraphs();
  }
}
