import type { Typeface } from "canvaskit-wasm";
import { create, registerFormat, type Font, type Glyph } from "fontkit/core";
import { WOFF2Font } from "fontkit/formats/WOFF2Font";
import type { Design } from "../../../../packages/shared/design/design.ts";
import { EMOJI_FONT, fontFiles, INTER } from "../../../../packages/shared/design-drawing/fonts.ts";
import type { PlacedNode } from "../../../../packages/shared/design-drawing/layout.ts";
import type { Letters } from "../../../../packages/shared/design-drawing/letters.ts";
import type { Texts } from "../../../../packages/shared/design-drawing/text.ts";
import type { DesignValues } from "../../../../packages/shared/design-drawing/values.ts";
import { filledWith, tag, type Color } from "./svg-markup.ts";

registerFormat(WOFF2Font);

type Colored = { color?: Color; glyph: Glyph };

interface Face {
  font: Font;
  isItalic: boolean;
  isAllOutlines: boolean;
  layersOf(glyph: number): Colored[];
}

const SKIA_SLANT = 0.25;
const PARTS_OF_A_PIXEL = 100;

function faceFrom(font: Font): Face {
  const { COLR, CPAL } = font;
  const { italic, oblique } = font["OS/2"].fsSelection;
  // fontkit 3.1.1 loses some layers of the coloured glyphs in WOFF2 fonts, and reads plain ones well: https://github.com/foliojs/fontkit/pull/470
  delete (font as Font & { directory: { tables: Record<string, unknown> } }).directory.tables.COLR;
  return {
    font,
    isItalic: italic || oblique,
    isAllOutlines: !COLR?.version,
    layersOf(id) {
      const colored = COLR?.baseGlyphRecord.find(({ gid }) => gid === id);
      if (!colored) return [{ glyph: font.getGlyph(id) }];
      return COLR!.layerRecords.slice(colored.firstLayerIndex, colored.firstLayerIndex + colored.numLayers).map(({ gid, paletteIndex }) => {
        const color = CPAL!.colorRecords[paletteIndex];
        return { glyph: font.getGlyph(gid), ...(color ? { color: [color.red, color.green, color.blue, color.alpha].map((channel) => channel / 255) } : {}) };
      });
    },
  };
}

function outlineAt({ path }: Glyph, { x, y, scale, slant }: { x: number; y: number; scale: number; slant: number }): string {
  let at = [0, 0];
  const apart = (numbers: number[]) => numbers.map((number) => String(number / PARTS_OF_A_PIXEL)).join(" ").replace(/\b0\./g, ".").replaceAll(" -", "-");
  return path.commands.map(({ command, args }) => {
    const points = Array.from({ length: args.length / 2 }, (_, nth) => {
      const [across, up] = [args[2 * nth]!, args[2 * nth + 1]!];
      return [x + (across + up * slant) * scale, y - up * scale].map((place) => Math.round(place * PARTS_OF_A_PIXEL));
    });
    const from = at;
    at = points.at(-1) ?? at;
    const steps = apart(points.flatMap(([px, py]) => [px! - from[0]!, py! - from[1]!]));
    switch (command) {
      case "moveTo": return `M${apart(at)}`;
      case "lineTo": return `l${steps}`;
      case "quadraticCurveTo": return `q${steps}`;
      case "bezierCurveTo": return `c${steps}`;
      case "closePath": return "z";
    }
  }).join("");
}

type BytesOf = (file: string) => Uint8Array;
export type LettersAsShapes = (design: Design, placed: PlacedNode, bytesOf: BytesOf) => string[] | null;

export function createLetters({ files, inLines }: Texts, colorIn: (text: string) => Color): LettersAsShapes {
  const opened = new Map<string, Face>(), varied = new Map<string, Face>();

  function faceOf(file: string, { fontWeight }: Letters, bytesOf: BytesOf): Face {
    const plain = opened.get(file) ?? faceFrom(create(bytesOf(file)) as Font), name = `${file} ${fontWeight}`;
    opened.set(file, plain);
    const face = varied.get(name) ?? ("wght" in plain.font.variationAxes ? faceFrom(plain.font.getVariation({ wght: fontWeight })) : plain);
    varied.set(name, face);
    return face;
  }

  const readingOf = (typeface: Typeface, text: string) => `${typeface.getFamilyName()} ${typeface.getGlyphIDs(text).join()}`;

  function fileOf(typeface: Typeface, text: string, { fonts }: Letters): string {
    const reading = readingOf(typeface, text);
    return [...fontFiles(fonts), INTER, EMOJI_FONT].filter(files.has).find((file) => {
      const one = files.fonts.matchFamilyStyle(file, {});
      const isTheOne = readingOf(one, text) === reading;
      one.delete();
      return isTheOne;
    })!;
  }

  return (design, placed, bytesOf) => {
    const { paragraph, runs, x, y, unitsPerPixel: units } = inLines(design, placed), { opacity = 1 } = placed.node as DesignValues;
    const text = Buffer.from(runs.map((run) => run.text).join("")), shapes: { fill: Color; d: string }[] = [], markup: string[] = [];
    const lettersAt = (byte: number): Letters => {
      let end = 0;
      return (runs.find((run) => byte < (end += Buffer.byteLength(run.text))) ?? runs.at(-1)!).letters;
    };
    const colorOf = ({ color }: Letters): Color => {
      const [red, green, blue, alpha] = Array.from(colorIn(color));
      return [red!, green!, blue!, alpha! * opacity];
    };
    const finish = () => markup.push(...shapes.splice(0).map(({ fill, d }) => tag("path", { d, ...filledWith(fill) })));
    function add(fill: Color, d: string): void {
      const same = shapes.find((shape) => String(shape.fill) === String(fill));
      if (same) same.d += d;
      else if (d) shapes.push({ fill, d });
    }

    for (const [line, { runs: parts }] of paragraph.getShapedLines().entries()) for (const { typeface, glyphs, offsets, positions, size } of parts) {
      const words = text.subarray(Math.min(...offsets), Math.max(...offsets)).toString();
      const file = fileOf(typeface, words, lettersAt(offsets[0]!));
      typeface.delete();
      const placeOf = (nth: number) => ({ x: x + positions[2 * nth]! / units, y: y + positions[2 * nth + 1]! / units });
      const stretches: { letters: Letters; from: number; to: number }[] = [];
      for (const [nth, id] of glyphs.entries()) {
        const letters = lettersAt(offsets[nth]!), face = faceOf(file, letters, bytesOf), color = colorOf(letters);
        if (!face.isAllOutlines) return null;
        const at = { ...placeOf(nth), scale: size / units / face.font.unitsPerEm, slant: letters.fontStyle === "italic" && !face.isItalic ? SKIA_SLANT : 0 };
        const { x: to } = placeOf(nth + 1), stretch = stretches.at(-1);
        if (stretch?.letters === letters) stretch.to = to;
        else stretches.push({ letters, from: at.x, to });
        const layers = face.layersOf(id);
        if (layers.length === 1 && !layers[0]!.color) add(color, outlineAt(layers[0]!.glyph, at));
        else {
          finish();
          markup.push(tag("g", { opacity: color[3]! < 1 ? color[3] : undefined }, layers.map((layer) => tag("path", { d: outlineAt(layer.glyph, at), ...filledWith(layer.color ?? color) })).join("")));
        }
      }
      const { left, width } = paragraph.getLineMetricsAt(line)!, { y: baseline } = placeOf(0);
      for (const { letters, from, to } of stretches.filter(({ letters: { textDecoration } }) => textDecoration !== "none")) {
        const { font } = faceOf(file, letters, bytesOf), scale = size / units / font.unitsPerEm, { yStrikeoutPosition, yStrikeoutSize } = font["OS/2"];
        const [up, thickness] = letters.textDecoration === "underline" ? [font.underlinePosition, font.underlineThickness] : [yStrikeoutPosition, yStrikeoutSize];
        const start = Math.max(from, x + left / units), end = Math.min(to, x + (left + width) / units);
        if (end > start) markup.push(tag("rect", { x: start, y: baseline - up * scale, width: end - start, height: thickness * scale, ...filledWith(colorOf(letters)) }));
      }
    }
    finish();
    return markup;
  };
}
