import type { CanvasKit } from "canvaskit-wasm";
import type { Design } from "../../../../packages/shared/design/design.ts";
import type { DesignExportScale, DesignPictureFormat } from "../../../../packages/shared/design/export.ts";
import { drawScreen } from "../../../../packages/shared/design-drawing/drawing.ts";
import type { PlacedNode } from "../../../../packages/shared/design-drawing/layout.ts";
import { reachBeforeOwnEffects } from "../../../../packages/shared/design-drawing/reach.ts";
import type { Texts } from "../../../../packages/shared/design-drawing/text.ts";
import { nodeLabel } from "../../../../packages/shared/design-drawing/warnings.ts";
import { createWhilePlaced, pathTo } from "../placing.ts";
import { pixelsOf, pngOf, type Pixels } from "../png.ts";
import { encoded } from "./encode.ts";
import { createGlass, type GlassPicture } from "./glass.ts";
import { pageOf, sheetOf, type PageOptions, type Sheet } from "./page.ts";
import type { ReachOf } from "./paint-order.ts";
import { createSvgs } from "./svg.ts";

interface PictureOrder { as: DesignPictureFormat; scale: DesignExportScale; node: string }
interface SvgOrder { as: "svg"; node: string }
export interface PageLinks { urls: Readonly<Record<string, string>>; pixelsAcross: Readonly<Record<string, number>>; withEmoji: boolean }
interface PageOrder extends PageLinks { as: "html" }
interface SheetOrder extends PageLinks { as: "sheet"; nth: number }

export interface ExportJob { exports: PictureOrder | SvgOrder | PageOrder | SheetOrder; design: Design; folder: string }

interface Replies {
  picture: { bytes: Uint8Array<ArrayBuffer>; w: number; h: number } | { problem: string };
  svg: { text: string; w: number; h: number; asPictures: string[] } | { problem: string };
  page: { html: string };
  sheet: Sheet & { glass: GlassPicture[] } | { problem: string };
}
export type ExportReply<Kind extends keyof Replies = keyof Replies> = Replies[Kind];

const MOST_PIXELS = 64_000_000;
const LONGEST_SIDE = { png: Infinity, jpeg: 65_535, webp: 16_383 };

const fullyCoveredPixels = (length: number) => Math.floor(length + 0.01);
const withoutSize = (label: string) => ({ problem: `${label} has no size, so there is nothing to export.` });

export function createExports(CK: CanvasKit, texts: Texts, load: (design: Design, folder: string) => void) {
  const whilePlaced = createWhilePlaced(texts), svgs = createSvgs(CK, texts);

  const reachOf: ReachOf = (part) => {
    const x = part.xInScreen + part.w / 2, y = part.yInScreen + part.h / 2;
    return reachBeforeOwnEffects(CK, { node: { id: "", type: "frame" }, xInScreen: x, yInScreen: y, w: 0, h: 0, children: [part] }, ({ xInScreen, yInScreen, w, h }) => [xInScreen, yInScreen, xInScreen + w, yInScreen + h]);
  };

  function aloneWithAllItDraws(part: PlacedNode): PlacedNode {
    const [left, top, right, bottom] = reachOf(part), { xInScreen: x, yInScreen: y, w, h } = part;
    const [before, above] = [Math.ceil(x - left), Math.ceil(y - top)];
    return { node: { id: "", type: "frame" }, xInScreen: x - before, yInScreen: y - above, w: before + Math.ceil(Math.max(w, right - x)), h: above + Math.ceil(Math.max(h, bottom - y)), children: [part] };
  }

  const withGlassAsPictures = createGlass(CK, texts, aloneWithAllItDraws);

  function wanted(design: Design, id: string, screen: PlacedNode): { root: PlacedNode; label: string } {
    const root = id === design.screens[0] ? screen : aloneWithAllItDraws(pathTo(design, id, screen).at(-1)!);
    return { root, label: nodeLabel(design, root === screen ? screen.node : root.children[0]!.node) };
  }

  async function svgOf(design: Design, { node: id }: SvgOrder, folder: string): Promise<ExportReply<"svg">> {
    const drawn = whilePlaced(design, design.screens[0]!, (screen) => {
      const { root, label } = wanted(design, id, screen), [w, h] = [fullyCoveredPixels(root.w), fullyCoveredPixels(root.h)];
      return w && h ? { w, h, ...svgs.draw(design, root, { id, folder }) } : withoutSize(label);
    });
    return "problem" in drawn ? drawn : { w: drawn.w, h: drawn.h, ...await svgs.write(drawn, folder) };
  }

  async function pictureOf(design: Design, { as: format, scale, node: id }: PictureOrder): Promise<ExportReply<"picture">> {
    const picture = whilePlaced(design, design.screens[0]!, (screen): { problem: string } | { w: number; h: number; pictured: Uint8Array<ArrayBuffer> | Pixels } => {
      const { root, label } = wanted(design, id, screen);
      const size = { w: fullyCoveredPixels(root.w * scale), h: fullyCoveredPixels(root.h * scale) };
      if (size.w < 1 || size.h < 1) return withoutSize(label);
      if (size.w * size.h > MOST_PIXELS || Math.max(size.w, size.h) > LONGEST_SIDE[format]) {
        return { problem: `${label} is too large for one picture: ${size.w} x ${size.h} pixels. ${scale > 1 ? "Choose a smaller scale." : `Choose ${format === "png" ? "" : "PNG or "}HTML, or export it part by part.`}` };
      }
      const pictured = (format === "png" ? pngOf : pixelsOf)(CK, size, (canvas) => {
        if (format === "jpeg") canvas.clear(CK.WHITE);
        canvas.scale(scale, scale);
        canvas.translate(-root.xInScreen, -root.yInScreen);
        drawScreen(CK, canvas, design, root, texts);
      });
      return { ...size, pictured };
    });
    if ("problem" in picture) return picture;
    const { w, h, pictured } = picture;
    return { w, h, bytes: "data" in pictured ? await encoded(format as "jpeg" | "webp", pictured) : pictured };
  }

  return async ({ exports, design, folder }: ExportJob): Promise<ExportReply> => {
    load(design, folder);
    if (exports.as === "svg") return svgOf(design, exports, folder);
    if (exports.as !== "html" && exports.as !== "sheet") return pictureOf(design, exports);
    const { urls, pixelsAcross, withEmoji } = exports;
    const options: PageOptions = { reachOf, withEmoji, pixelsAcross, urlOf: (file) => urls[file]! };
    return whilePlaced(design, design.screens[0]!, (screen) => {
      if (exports.as === "html") return { html: pageOf(design, screen, options) };
      const [w, h] = [fullyCoveredPixels(screen.w), fullyCoveredPixels(screen.h)];
      if (w < 1 || h < 1) return withoutSize(nodeLabel(design, screen.node));
      const { seen, glass } = withGlassAsPictures(design, screen, `glass-${exports.nth}`);
      return { ...sheetOf(design, seen, { w, h, nth: exports.nth }, options), glass };
    });
  };
}
