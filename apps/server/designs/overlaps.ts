import type { Design } from "../../../packages/shared/design/design.ts";
import type { DesignValues } from "../../../packages/shared/design-drawing/values.ts";
import { nodeLabel } from "../../../packages/shared/design-drawing/warnings.ts";
import { placeOnCanvas, type Size } from "./placing.ts";

const MOST_NAMED = 4;
const SLACK = 1;

export function overlapWarning(design: Design, touched: readonly string[], layOutSize: (screen: string) => Size): string | null {
  function lieOver(id: string, other: string): boolean {
    const a = { ...placeOnCanvas(design.nodes[id]!), size: layOutSize(id) }, b = placeOnCanvas(design.nodes[other]!);
    const { width } = design.nodes[other]! as DesignValues;
    if (b.x >= a.x + a.size.w - SLACK || b.y >= a.y + a.size.h - SLACK || (typeof width === "number" && b.x + width <= a.x + SLACK)) return false;
    const { w, h } = layOutSize(other);
    return b.x + w > a.x + SLACK && b.y + h > a.y + SLACK && h > SLACK;
  }

  const over = new Set(touched.flatMap((id) => design.screens.filter((other) => other !== id && lieOver(id, other)).flatMap((other) => [id, other])));
  if (!over.size) return null;
  const labels = design.screens.filter((id) => over.has(id)).map((id) => nodeLabel(design, design.nodes[id]!));
  const named = labels.length > MOST_NAMED ? [...labels.slice(0, MOST_NAMED - 1), `${labels.length - MOST_NAMED + 1} more`] : labels;
  return `${named.slice(0, -1).join(", ")} and ${named.at(-1)} lie over each other on the Canvas. Give each a place of its own with left and top.`;
}
