import type { CanvasKit } from "canvaskit-wasm";
import { inCanvasOrder } from "../../../packages/shared/design/canvas-order.ts";
import type { Design, DesignNode } from "../../../packages/shared/design/design.ts";
import { chooseFonts } from "../../../packages/shared/design-drawing/font-choice.ts";
import type { createScreens } from "../../../packages/shared/design-drawing/screens.ts";
import type { PlacedNode } from "../../../packages/shared/design-drawing/layout.ts";
import { turnOf } from "../../../packages/shared/design-drawing/turns.ts";
import { nodeLabel } from "../../../packages/shared/design-drawing/warnings.ts";
import { pathTo, sizeOf, type WhilePlaced } from "./placing.ts";
import { pngOf } from "./png.ts";
import { fewestReadableSheets, LABEL_HEIGHT, MOST_ON_SHEET, MOST_SHEETS, scaleFor, type Sheet } from "./sheets.ts";
import type { ViewReply } from "./view-jobs.ts";

export interface ViewPicture { png: Uint8Array<ArrayBuffer>; shows: string }

const CANVAS_COLOR = "#e7e5e4";
const LABEL_COLOR = "#44403c";
const AROUND_PART = 12;
const SMALL_TEXT_SCALE = 0.7;

const labelOf = (screen: string) => `label of ${screen}`;

function withLabelScreens(design: Design, screens: readonly string[], sheets: readonly Sheet[]): Design {
  const widths = sheets.flatMap(({ labelPlaces }) => labelPlaces.map(({ w }) => w));
  const labels = screens.flatMap((id, at): DesignNode[] => {
    const words = `${labelOf(id)}: words`;
    return [
      { id: labelOf(id), type: "frame", width: widths[at]!, height: LABEL_HEIGHT, children: [words] },
      { id: words, type: "text", text: `${id} ${design.nodes[id]!.name ?? ""}`, color: LABEL_COLOR, fontSize: 12, fontWeight: 600, lineHeight: LABEL_HEIGHT / 12 },
    ];
  });
  const labelled: Design = { ...design, nodes: Object.fromEntries(labels.map((node) => [node.id, node])) };
  chooseFonts(labelled, () => undefined);
  return { ...design, screens: [...screens, ...screens.map(labelOf)], nodes: { ...design.nodes, ...labelled.nodes } };
}

export function createPictures(CK: CanvasKit, screens: ReturnType<typeof createScreens>, whilePlaced: WhilePlaced) {
  const background = CK.parseColorString(CANVAS_COLOR);

  function edgesOnScreen(path: readonly PlacedNode[]) {
    const { xInScreen: left, yInScreen: top, w, h } = path.at(-1)!;
    const turn = path.reduce((outer, part) => {
      const own = turnOf(CK, part);
      return own ? CK.Matrix.multiply(outer, own) : outer;
    }, CK.Matrix.identity());
    const corners = CK.Matrix.mapPoints(turn, [left, top, left + w, top, left + w, top + h, left, top + h]);
    const across = corners.filter((_, at) => at % 2 === 0), down = corners.filter((_, at) => at % 2 === 1);
    return { left: Math.min(...across), right: Math.max(...across), top: Math.min(...down), bottom: Math.max(...down) };
  }

  function partOf(design: Design, screenId: string, id: string): ViewReply<"picture"> {
    const { part, x, y, w, h } = whilePlaced(design, screenId, (screen) => {
      const path = pathTo(design, id, screen), { left, right, top, bottom } = edgesOnScreen(path);
      const around = id === screenId ? 0 : AROUND_PART;
      const x = Math.max(0, left - around), y = Math.max(0, top - around);
      return { part: path.at(-1)!, x, y, w: Math.min(screen.w, right + around) - x, h: Math.min(screen.h, bottom + around) - y };
    });
    const label = nodeLabel(design, part.node);
    if (part.w < 1 || part.h < 1) return { problem: `${label} is ${sizeOf(part)}, so there is nothing to see.` };
    if (w < 1 || h < 1) return { problem: `${label} lies outside its Screen, so there is nothing to see.` };
    const scale = scaleFor({ w, h });
    const { drawing } = screens.of({ ...design, screens: [screenId] }).get(screenId)!;
    const png = pngOf(CK, { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) }, (canvas) => {
      canvas.clear(background);
      canvas.scale(scale, scale);
      canvas.translate(-x, -y);
      canvas.drawPicture(drawing);
    });
    return {
      pictures: [{ png, shows: `${label}, ${sizeOf(part)}, at ${scale.toFixed(2)} times its size.` }],
      ...(scale < SMALL_TEXT_SCALE ? { note: "For small text, take a picture of one part of it." } : {}),
    };
  }

  function overviewOf(design: Design, load: (design: Design) => void): ViewReply<"picture"> {
    const boxes = screens.of(design);
    const ids = inCanvasOrder([...boxes].map(([id, { boxOnCanvas }]) => ({ id, ...boxOnCanvas }))).map(({ id }) => id).slice(0, MOST_SHEETS * MOST_ON_SHEET);
    const sheets = fewestReadableSheets(ids.map((id) => boxes.get(id)!.boxOnCanvas));
    const labelled = withLabelScreens(design, ids, sheets);
    load(labelled);
    const drawn = screens.of(labelled);
    let before = 0;
    const pictures = sheets.map((sheet) => {
      const its = ids.slice(before, before += sheet.labelPlaces.length);
      const png = pngOf(CK, sheet, (canvas) => {
        canvas.clear(background);
        for (const [at, { x, y }] of sheet.labelPlaces.entries()) {
          canvas.save();
          canvas.translate(x, y);
          canvas.drawPicture(drawn.get(labelOf(its[at]!))!.drawing);
          canvas.translate(0, LABEL_HEIGHT);
          canvas.scale(sheet.scale, sheet.scale);
          canvas.drawPicture(drawn.get(its[at]!)!.drawing);
          canvas.restore();
        }
      });
      return { png, shows: `Screens ${before - its.length + 1} to ${before} of ${design.screens.length}, at ${sheet.scale.toFixed(2)} times their size.` };
    });
    const left = design.screens.length - ids.length;
    return { pictures, note: `Each Screen is under its id and name. They are in the order they have on the Canvas, row by row and from left to right, not in their places there.${left ? ` The last ${left} are in no picture: take each by its id.` : ""}` };
  }

  return { partOf, overviewOf };
}
