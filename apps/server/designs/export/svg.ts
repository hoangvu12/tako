import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Canvas, CanvasKit } from "canvaskit-wasm";
import type { Design } from "../../../../packages/shared/design/design.ts";
import { drawScreen } from "../../../../packages/shared/design-drawing/drawing.ts";
import { isBundled } from "../../../../packages/shared/design-drawing/fonts.ts";
import type { PlacedNode } from "../../../../packages/shared/design-drawing/layout.ts";
import { imageSize } from "../../../../packages/shared/design-drawing/media-size.ts";
import type { Texts } from "../../../../packages/shared/design-drawing/text.ts";
import { drawingBytes } from "../drawing-files.ts";
import { createSvgCanvas, imageOfFile, type Sheets, type Unheld } from "./svg-canvas.ts";
import { createSvgImages, type SvgImage } from "./svg-images.ts";
import { createLetters } from "./svg-letters.ts";
import { tag } from "./svg-markup.ts";

export interface DrawnSvg { definitions: string[]; images: SvgImage[]; body: string }

const atTheOrigin = (placed: PlacedNode, left: number, top: number): PlacedNode =>
  ({ ...placed, xInScreen: placed.xInScreen - left, yInScreen: placed.yInScreen - top, children: placed.children.map((child) => atTheOrigin(child, left, top)) });

function onlyWhatLiesUnder(CK: CanvasKit, canvas: Canvas, { nth, around }: Sheets): Canvas {
  let sheets = 0, isDone = false;
  const startAgainOnClearSheet = () => {
    canvas.clear(CK.TRANSPARENT);
    return canvas.save();
  };
  return new Proxy(canvas, {
    get(_, name) {
      if (isDone) return () => 0;
      if (name !== "saveLayer") return (Reflect.get(canvas, name) as () => unknown).bind(canvas);
      return (...order: Parameters<Canvas["saveLayer"]>) => {
        sheets += 1;
        if (around.includes(sheets)) return startAgainOnClearSheet();
        const depth = canvas.saveLayer(...order);
        if (sheets === nth) {
          canvas.restore();
          isDone = true;
        }
        return depth;
      };
    },
  });
}

export function createSvgs(CK: CanvasKit, texts: Texts) {
  const lettersAsShapes = createLetters(texts, (color) => CK.parseColorString(color));
  const images = createSvgImages(CK);

  return {
    draw(design: Design, placed: PlacedNode, { id, folder }: { id: string; folder: string }): DrawnSvg {
      const bytesOf = (file: string) => (isBundled(file) ? drawingBytes(file) : readFileSync(join(folder, file)));
      const root = atTheOrigin(placed, placed.xInScreen, placed.yInScreen), { w, h } = root;
      const svg = createSvgCanvas(CK, { size: { w, h }, ids: id, drawUnder: (canvas, sheets) => drawScreen(CK, onlyWhatLiesUnder(CK, canvas, sheets), design, root, texts) });
      const files = { ...texts.files, image: (file: string, width: number) => texts.files.image(file, width) && imageOfFile(file, imageSize(file)) };
      drawScreen(svg.CK, svg.canvas, design, root, {
        ...texts, files,
        draw(_, __, text) {
          const shapes = lettersAsShapes(design, text, bytesOf);
          if (shapes) return shapes.forEach(svg.write);
          const [x, y, right, bottom] = texts.reach(design, text);
          svg.place({ x, y, w: right - x, h: bottom - y, insteadOf: "letters of colour fonts", draw: (canvas) => texts.draw(canvas, design, text) });
        },
      });
      return {
        body: svg.body(),
        definitions: [...svg.definitions].map(([markup, name]) => markup.replace(/^<\w+/, `$& id="${name}"`)),
        images: [...svg.pictures.values()].map(({ id, picture }) => ("file" in picture ? { id, ...picture } : { id, w: picture.w, h: picture.h, insteadOf: picture.insteadOf, pixels: images.drawn(picture) })),
      };
    },
    async write({ w, h, body, ...drawn }: DrawnSvg & { w: number; h: number }, folder: string): Promise<{ text: string; asPictures: Unheld[] }> {
      const pictures = await Promise.all(drawn.images.map((image) => images.written(image, folder)));
      const definitions = [...drawn.definitions, ...pictures.map(({ markup }) => markup)];
      const text = [...(definitions.length ? [tag("defs", {}, `\n${definitions.join("\n")}\n`)] : []), body].join("\n");
      return {
        text: `${tag("svg", { xmlns: "http://www.w3.org/2000/svg", "xmlns:xlink": "http://www.w3.org/1999/xlink", width: w, height: h, viewBox: `0 0 ${w} ${h}` }, `\n${text}\n`)}\n`,
        asPictures: [...new Set(pictures.flatMap(({ insteadOf }) => insteadOf ?? []))],
      };
    },
  };
}
