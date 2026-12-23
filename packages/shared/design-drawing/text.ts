import type { Canvas, CanvasKit, Paragraph, StrutStyle, TextStyle } from "canvaskit-wasm";
import type { Design, DesignNode } from "../design/design.ts";
import type { DrawingFiles } from "./files.ts";
import { EMOJI_FONT, fontFiles, INTER, isLatinSlice } from "./fonts.ts";
import type { MeasureText, PlacedNode } from "./layout.ts";
import { lettersOf, runsOf, type Letters, type Run } from "./letters.ts";
import type { Reach } from "./reach.ts";
import type { DesignValues } from "./values.ts";

/** Chrome and Safari place lines in 64ths of a pixel, Skia rounds their height to a whole unit: paragraphs are 64 times as large. */
const UNITS = 64;
const ROUNDING_SLACK = 1;
/** Skia draws no letters larger than this, it only sets them further apart. */
const LARGEST_FONT_SIZE = 16384;
const ANY_WIDTH = 1e9;

/** Skia's 32-bit numbers turn 29.5 into 29.499998. */
const toWhole = (length: number) => Math.round(Math.round(length * 1000) / 1000);

/** What the emoji variation selector asks for, such as ❤️: text fonts have some of these too, as plain signs. */
const AS_EMOJI = /(.\uFE0F\u20E3?(?:\u200D.\uFE0F?)*)/su;

/** Letters no Latin slice has. HarfBuzz builds ế from the ê and the accent in it, one on top of the other, and doesn't ask the slice that has the letter. */
const BEYOND_A_LATIN_SLICE = /([\u0100-\u0130\u0132-\u0151\u0154-\u024F\u1E00-\u1EFF]+)/;

const HALF_A_LETTER = /[\uD800-\uDBFF]$/;

interface SetText {
  paragraph: Paragraph;
  units: number;
  runs: Run[];
  wraps: boolean;
  mostLines: number;
  evenLineHeight?: number;
  widest: number;
  narrowest: number;
  setAgain(runs: Run[]): Paragraph;
}

export interface BrokenText { paragraph: Paragraph; runs: Run[]; x: number; y: number; unitsPerPixel: number }

export interface Texts {
  files: DrawingFiles;
  measure: MeasureText;
  inLines(design: Design, placed: PlacedNode): BrokenText;
  draw(canvas: Canvas, design: Design, placed: PlacedNode): void;
  reach(design: Design, placed: PlacedNode): Reach;
  freeParagraphs(): void;
  close(): void;
}

function cutAfter(runs: readonly Run[], chars: number): Run[] {
  let left = chars;
  return runs.map(({ text, letters }) => {
    const kept = text.slice(0, Math.max(0, left)).replace(HALF_A_LETTER, "");
    left -= text.length;
    return { text: kept, letters };
  });
}

export function createTexts(CK: CanvasKit, files: DrawingFiles): Texts {
  const collection = CK.FontCollection.Make();
  collection.setDefaultFontManager(files.fonts);
  const ALIGN = { left: CK.TextAlign.Left, center: CK.TextAlign.Center, right: CK.TextAlign.Right };
  const DECORATION = { none: CK.NoDecoration, underline: CK.UnderlineDecoration, "line-through": CK.LineThroughDecoration };
  const SLANT = { normal: CK.FontSlant.Upright, italic: CK.FontSlant.Italic };
  const live = new Map<DesignNode, SetText>();
  const made: Paragraph[] = [];

  const stackOf = ({ fonts }: Letters) => [...new Set([...fontFiles(fonts), INTER])].filter(files.has);

  /** `line-height: normal`, rounded as Chrome and Safari do. */
  function normalLineHeight(file: string, fontSize: number): number {
    const typeface = files.fonts.matchFamilyStyle(file, { weight: CK.FontWeight.Normal });
    const font = new CK.Font(typeface, fontSize);
    const { ascent, descent, leading } = font.getMetrics();
    font.delete();
    typeface.delete();
    return toWhole(-ascent) + toWhole(descent) + toWhole(leading);
  }

  function set(design: Design, node: DesignNode): SetText {
    const { lineHeight: asked, textAlign = "left", whiteSpace, lineClamp = Infinity, opacity = 1 } = node as DesignValues;
    const wraps = whiteSpace !== "nowrap";
    const outer = lettersOf(node);
    const runs = runsOf(design, node).map((run) => (wraps ? run : { ...run, text: run.text.replace(/\s+/g, " ") }));
    const largest = Math.max(outer.fontSize, ...runs.map(({ letters }) => letters.fontSize));
    const units = Math.min(UNITS, 2 ** Math.floor(Math.log2(LARGEST_FONT_SIZE / largest)));
    const linesAlike = runs.every(({ letters }) => letters.fontSize === outer.fontSize && letters.fontFamily === outer.fontFamily);

    function lineHeightOf(letters: Letters): number {
      if (asked === undefined) return normalLineHeight(stackOf(letters)[0]!, letters.fontSize);
      return typeof asked === "string" ? parseFloat(asked) : Math.floor(asked * letters.fontSize * UNITS) / UNITS;
    }
    const lineOf = (letters: Letters) =>
      ({ fontSize: letters.fontSize * units, heightMultiplier: lineHeightOf(letters) / letters.fontSize, halfLeading: true }) satisfies TextStyle & StrutStyle;

    function faded(color: string): Float32Array {
      const [red, green, blue, alpha] = CK.parseColorString(color);
      return CK.Color4f(red, green, blue, alpha! * opacity);
    }

    const styleOf = (letters: Letters): TextStyle => ({
      ...lineOf(letters),
      color: faded(letters.color),
      fontFamilies: stackOf(letters),
      fontStyle: { slant: SLANT[letters.fontStyle] },
      fontVariations: [{ axis: "wght", value: letters.fontWeight }],
      letterSpacing: letters.letterSpacing * units,
      decoration: DECORATION[letters.textDecoration],
      decorationColor: faded(letters.color),
    });

    function setAgain(parts: Run[]): Paragraph {
      const builder = CK.ParagraphBuilder.MakeFromFontCollection(new CK.ParagraphStyle({
        applyRoundingHack: false,
        textAlign: ALIGN[textAlign],
        textStyle: styleOf(outer),
        strutStyle: { ...lineOf(outer), strutEnabled: true, forceStrutHeight: linesAlike, fontFamilies: [stackOf(outer)[0]!] },
      }), collection);
      for (const { text, letters } of parts) {
        const style = styleOf(letters), stack = stackOf(letters), [first, ...others] = stack;
        const add = (part: string, fontFamilies: string[]) => {
          builder.pushStyle(new CK.TextStyle({ ...style, fontFamilies }));
          builder.addText(part);
          builder.pop();
        };
        for (const [i, part] of text.split(AS_EMOJI).entries()) {
          if (i % 2) add(part, [EMOJI_FONT, ...stack].filter(files.has));
          else if (!isLatinSlice(first!)) add(part, stack);
          else for (const [j, some] of part.split(BEYOND_A_LATIN_SLICE).entries()) add(some, j % 2 ? [...others, first!] : stack);
        }
      }
      const paragraph = builder.build();
      builder.delete();
      made.push(paragraph);
      return paragraph;
    }

    const paragraph = setAgain(runs);
    paragraph.layout(ANY_WIDTH);
    const widest = Math.ceil(paragraph.getMaxIntrinsicWidth()) / units;
    return {
      paragraph, units, runs, wraps, mostLines: lineClamp, setAgain, widest,
      narrowest: wraps ? Math.ceil(paragraph.getMinIntrinsicWidth()) / units : widest,
      ...(linesAlike ? { evenLineHeight: lineHeightOf(outer) } : {}),
    };
  }

  function textOf(design: Design, node: DesignNode): SetText {
    const text = live.get(node) ?? set(design, node);
    live.set(node, text);
    return text;
  }

  const breakLines = (paragraph: Paragraph, { units, wraps, widest }: SetText, width: number) => paragraph.layout((wraps ? width : Math.max(width, widest)) * units + ROUNDING_SLACK);

  function heightOf({ paragraph, units, mostLines, evenLineHeight }: SetText): number {
    if (evenLineHeight !== undefined) return Math.min(paragraph.getNumberOfLines(), mostLines) * evenLineHeight;
    return paragraph.getLineMetrics().slice(0, mostLines).reduce((height, line) => height + line.height, 0) / units;
  }

  function clamped(text: SetText, width: number): Pick<SetText, "paragraph" | "runs"> {
    const { paragraph, units, runs, wraps, widest, mostLines, setAgain } = text;
    const fits = paragraph.getNumberOfLines() <= mostLines && (wraps || widest <= width);
    if (fits) return text;
    const lastLine = paragraph.getLineMetricsAt(mostLines - 1);
    let kept = wraps ? lastLine!.endIndex : paragraph.getGlyphPositionAtCoordinate(width * units, 0).pos;
    for (;;) {
      const cut = cutAfter(runs, kept);
      cut.push({ text: "…", letters: (cut.findLast((run) => run.text) ?? runs[0]!).letters });
      const shorter = setAgain(cut);
      shorter.layout(width * units + ROUNDING_SLACK);
      if (shorter.getNumberOfLines() <= mostLines || kept <= 0) return { paragraph: shorter, runs: cut };
      kept -= 1;
    }
  }

  function inLines(design: Design, { node, xInScreen, yInScreen, w }: PlacedNode): BrokenText {
    const text = textOf(design, node);
    breakLines(text.paragraph, text, w);
    const { paragraph, runs } = text.mostLines === Infinity ? text : clamped(text, w);
    // Skia puts half of the letter spacing before each letter, browsers put all of it after
    return { paragraph, runs, x: xInScreen - lettersOf(node).letterSpacing / 2, y: yInScreen, unitsPerPixel: text.units };
  }

  function freeParagraphs(): void {
    for (const paragraph of made.splice(0)) paragraph.delete();
    live.clear();
  }

  return {
    files,
    measure(design, node, known, available) {
      const text = textOf(design, node);
      const { widest, narrowest } = text;
      const room = available.width === "max-content" ? widest : available.width === "min-content" ? narrowest : available.width;
      const width = known.width ?? Math.min(widest, Math.max(narrowest, room));
      breakLines(text.paragraph, text, width);
      return { width, height: known.height ?? heightOf(text) };
    },
    inLines,
    draw(canvas, design, placed) {
      const { paragraph, x, y, unitsPerPixel } = inLines(design, placed);
      canvas.save();
      canvas.translate(x, y);
      canvas.scale(1 / unitsPerPixel, 1 / unitsPerPixel);
      canvas.drawParagraph(paragraph, 0, 0);
      canvas.restore();
    },
    reach(design, { node, xInScreen: x, yInScreen: y, w, h }) {
      const { narrowest } = textOf(design, node);
      return [x - h, y - h, x + Math.max(w, narrowest) + h, y + 2 * h];
    },
    freeParagraphs,
    close() {
      freeParagraphs();
      collection.delete();
      files.close();
    },
  };
}
