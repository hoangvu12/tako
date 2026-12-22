import type { CanvasKit } from "canvaskit-wasm";
import { pixelsOf } from "./css/lengths.ts";
import { transformIn, type Transform } from "./css/transform.ts";
import type { PlacedNode } from "./layout.ts";
import type { DesignValues } from "./values.ts";

const radians = (degrees: number) => (degrees * Math.PI) / 180;

export function turnOf({ Matrix }: CanvasKit, { node, xInScreen, yInScreen, w, h }: PlacedNode): number[] | null {
  const { transform } = node as DesignValues;
  if (!transform) return null;
  const x = xInScreen + w / 2, y = yInScreen + h / 2;
  const matrixOf = (step: Transform): number[] => {
    switch (step.does) {
      case "translate": return Matrix.translated(pixelsOf(step.x, w), pixelsOf(step.y, h));
      case "rotate": return Matrix.rotated(radians(step.degrees));
      case "scale": return Matrix.scaled(step.x, step.y);
      case "skew": return Matrix.skewed(Math.tan(radians(step.x)), Math.tan(radians(step.y)));
    }
  };
  return Matrix.multiply(Matrix.translated(x, y), ...transformIn(transform)!.map(matrixOf), Matrix.translated(-x, -y));
}
