import type { CanvasKit } from "canvaskit-wasm";
import type { DesignNode } from "../design/design.ts";
import { zIndexOf } from "./drawing.ts";
import type { PlacedNode } from "./layout.ts";
import { turnOf } from "./turns.ts";
import type { DesignValues } from "./values.ts";

export interface Point { x: number; y: number }

export interface SeenPart {
  node: DesignNode;
  cornersOnCanvas: Point[];
  cutsOff: boolean;
  childrenBackToFront: SeenPart[];
}

export function partsOf(CK: CanvasKit, screen: PlacedNode): SeenPart {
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
      cornersOnCanvas: [corner(x, y), corner(x + w, y), corner(x + w, y + h), corner(x, y + h)],
      cutsOff: placed === screen || (node as DesignValues).overflow === "hidden",
      childrenBackToFront: children.filter((child) => (child.node as DesignValues).opacity !== 0).toSorted((a, b) => zIndexOf(a) - zIndexOf(b)).map((child) => see(child, matrix)),
    };
  }

  const { left = 0, top = 0 } = screen.node as { left?: number; top?: number };
  return see(screen, Matrix.translated(left, top));
}
