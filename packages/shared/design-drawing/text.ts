import type { Canvas, CanvasKit, Paragraph, StrutStyle, TextStyle } from "canvaskit-wasm";
import type { DesignNode } from "../design/design.ts";
import { DEFAULT_FONT, EMOJI_FONT, fontStack } from "./fonts.ts";
import type { MeasureText, PlacedNode } from "./layout.ts";
import type { DesignValues } from "./values.ts";

/** Chrome and Safari place lines in 64ths of a pixel, Skia rounds their height to a whole unit: paragraphs are 64 times as large. */
const UNITS = 64;
const ANY_WIDTH = 1e9;

/** What the emoji variation selector asks for, such as ❤️: text fonts have some of these too, as plain signs. */
const AS_EMOJI = /(.\uFE0F\u20E3?(?:\u200D.\uFE0F?)*)/su;

interface SetText {
  paragraph: Paragraph;
  lineHeight: number;
  widest: number;
  narrowest: number;
}

export interface Texts {
  measure: MeasureText;
  draw(canvas: Canvas, placed: PlacedNode): void;
  freeParagraphs(): void;
  close(): void;
}

export function createTexts(CK: CanvasKit, files: ReadonlyMap<string, Uint8Array>): Texts {
  const provider = CK.TypefaceFontProvider.Make();
  const collection = CK.FontCollection.Make();
  for (const [file, bytes] of files) provider.registerFont(bytes, file);
  collection.setDefaultFontManager(provider);
  const ALIGN = { left: CK.TextAlign.Left, center: CK.TextAlign.Center, right: CK.TextAlign.Right };
  const live = new Map<DesignNode, SetText>();

  /** `line-height: normal`, rounded as Chrome and Safari do. */
  function normalLineHeight(file: string, fontSize: number): number {
    const typeface = provider.matchFamilyStyle(file, { weight: CK.FontWeight.Normal });
    const font = new CK.Font(typeface, fontSize);
    const { ascent, descent, leading } = font.getMetrics();
    font.delete();
    typeface.delete();
    return Math.round(-ascent) + Math.round(descent) + Math.round(leading);
  }

  function set(node: DesignNode): SetText {
    const { color = "#000000", fontFamily = DEFAULT_FONT, fontSize = 16, fontWeight = 400, lineHeight: times, textAlign = "left" } = node as DesignValues;
    const fonts = fontStack(fontFamily);
    const lineHeight = times === undefined ? normalLineHeight(fonts[0]!, fontSize) : Math.floor(times * fontSize * UNITS) / UNITS;
    const line = { fontSize: fontSize * UNITS, heightMultiplier: lineHeight / fontSize, halfLeading: true } satisfies TextStyle & StrutStyle;
    const style: TextStyle = { ...line, color: CK.parseColorString(color), fontFamilies: fonts, fontVariations: [{ axis: "wght", value: fontWeight }] };
    const builder = CK.ParagraphBuilder.MakeFromFontCollection(new CK.ParagraphStyle({
      applyRoundingHack: false,
      textAlign: ALIGN[textAlign],
      textStyle: style,
      strutStyle: { ...line, strutEnabled: true, forceStrutHeight: true, fontFamilies: [fonts[0]!] },
    }), collection);
    for (const [i, part] of (node.text ?? "").split(AS_EMOJI).entries()) {
      builder.pushStyle(new CK.TextStyle(i % 2 ? { ...style, fontFamilies: [EMOJI_FONT, ...fonts] } : style));
      builder.addText(part);
      builder.pop();
    }
    const paragraph = builder.build();
    builder.delete();
    paragraph.layout(ANY_WIDTH);
    return { paragraph, lineHeight, widest: Math.ceil(paragraph.getMaxIntrinsicWidth()) / UNITS, narrowest: Math.ceil(paragraph.getMinIntrinsicWidth()) / UNITS };
  }

  function textOf(node: DesignNode): SetText {
    const text = live.get(node) ?? set(node);
    live.set(node, text);
    return text;
  }

  /** A unit wider than asked, so a width that lost its last bits in the layout doesn't push a word to the next line. */
  const breakLines = (paragraph: Paragraph, width: number) => paragraph.layout(width * UNITS + 1);

  function freeParagraphs(): void {
    for (const { paragraph } of live.values()) paragraph.delete();
    live.clear();
  }

  return {
    measure(node, known, available) {
      const { paragraph, lineHeight, widest, narrowest } = textOf(node);
      const room = available.width === "max-content" ? widest : available.width === "min-content" ? narrowest : available.width;
      const width = known.width ?? Math.min(widest, Math.max(narrowest, room));
      breakLines(paragraph, width);
      return { width, height: known.height ?? paragraph.getNumberOfLines() * lineHeight };
    },
    draw(canvas, { node, xInScreen, yInScreen, w }) {
      const { paragraph } = textOf(node);
      breakLines(paragraph, w);
      canvas.save();
      canvas.translate(xInScreen, yInScreen);
      canvas.scale(1 / UNITS, 1 / UNITS);
      canvas.drawParagraph(paragraph, 0, 0);
      canvas.restore();
    },
    freeParagraphs,
    close() {
      freeParagraphs();
      collection.delete();
      provider.delete();
    },
  };
}
