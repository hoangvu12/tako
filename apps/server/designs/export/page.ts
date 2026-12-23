import type { Design, DesignNode } from "../../../../packages/shared/design/design.ts";
import { declarationsOf, svgOf, type Declaration, type UrlOf } from "../../../../packages/shared/design-drawing/css/declarations.ts";
import type { PlacedNode } from "../../../../packages/shared/design-drawing/layout.ts";
import { imageSize } from "../../../../packages/shared/design-drawing/media-size.ts";
import type { DesignValues } from "../../../../packages/shared/design-drawing/values.ts";
import { familiesFor, fontFaces, hasEmoji, type SheetOfFont } from "./font-faces.ts";
import { createUniqueNames, webName } from "./names.ts";
import { inPaintOrder, type ReachOf } from "./paint-order.ts";

export const STYLES_FILE = "styles.css";

const LANDMARKS = new Map([["header", "header"], ["footer", "footer"], ["nav", "nav"], ["navigation", "nav"], ["navigation bar", "nav"], ["navbar", "nav"], ["tab bar", "nav"]]);
const BUTTON = /\bbutton$/i, HEADING = /\b(?:title|heading|headline)$/i;

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const lookOf = (node: DesignNode) => node as DesignValues;
const ruleOf = (selector: string, declarations: readonly Declaration[]) => [`${selector} {`, ...declarations.map(([property, value]) => `  ${property}: ${value};`), "}"].join("\n");
const indented = (text: string, by: string) => text.replace(/^(?=.)/gm, by);

export function stylesFor(nodes: readonly DesignNode[], sheetOf: SheetOfFont, urlOf: UrlOf): { css: string; fontFiles: string[] } {
  const { css, files } = fontFaces(nodes, sheetOf, urlOf);
  const rules = [
    ruleOf("*", [["box-sizing", "border-box"]]),
    ruleOf("body", [["margin", "0"], ["color", "#000000"], ["font-family", familiesFor(undefined, hasEmoji(nodes))], ["font-size", "16px"], ["font-optical-sizing", "none"], ["font-synthesis", "style"], ["-webkit-print-color-adjust", "exact"], ["print-color-adjust", "exact"]]),
    ruleOf("h1, h2, p, button", [["margin", "0"], ["font", "inherit"], ["white-space", "pre-wrap"], ["overflow-wrap", "break-word"]]),
    ruleOf("button", [["padding", "0"], ["border", "0"], ["background", "none"], ["color", "inherit"], ["text-align", "inherit"], ["cursor", "pointer"]]),
    ruleOf("svg", [["width", "auto"], ["height", "auto"], ["overflow", "clip"]]),
  ];
  return { css: `${[css, ...rules].join("\n\n")}\n`, fontFiles: files };
}

function createClasses(prefix: string) {
  const unique = createUniqueNames(), names = new Map<string, string>(), rules: string[] = [];
  return {
    rules,
    classFor(node: DesignNode, declarations: readonly Declaration[]): string {
      const same = JSON.stringify(declarations), known = names.get(same);
      if (known || !declarations.length) return known ?? "";
      const name = `${prefix}${webName(node.name, node.type)}`, selector = unique(/^\d/.test(name) ? `${node.type}-${name}` : name);
      names.set(same, selector);
      rules.push(ruleOf(`.${selector}`, declarations));
      return selector;
    },
  };
}

function isPlainButton({ node, children }: PlacedNode): boolean {
  const { display = "flex", flexDirection = "row", alignItems } = lookOf(node);
  return BUTTON.test(node.name ?? "") && display === "flex" && flexDirection === "row" && alignItems === "center"
    && children.every((child) => lookOf(child.node).position !== "absolute" && child.node.type !== "frame");
}

const isHeading = ({ type, name = "" }: DesignNode) => type === "text" && HEADING.test(name);
const allIn = (placed: PlacedNode): DesignNode[] => [placed.node, ...placed.children.flatMap(allIn)];

function withoutItsPlaceOnTheCanvas(screen: DesignNode): DesignNode {
  const { left: _left, top: _top, position: _position, width, height, ...look } = screen as DesignNode & DesignValues;
  return { ...look, ...(typeof width === "number" ? { width } : {}), ...(typeof height === "number" ? { height } : {}), overflow: "hidden" } as DesignNode;
}

const AROUND_A_SCREEN: readonly Declaration[] = [["display", "flex"], ["width", "max-content"], ["max-width", "100%"], ["margin", "0 auto"]];

export interface PageOptions { reachOf: ReachOf; urlOf: UrlOf; pixelsAcross: Readonly<Record<string, number>>; withEmoji: boolean }
interface Written { body: string; rules: string[] }

function written(design: Design, main: PlacedNode, around: readonly Declaration[], { reachOf, urlOf, pixelsAcross, withEmoji }: PageOptions, prefix = ""): Written {
  const { rules, classFor } = createClasses(prefix);
  const more = inPaintOrder(main, reachOf);
  const sizeOf = (node: DesignNode) => lookOf(node).fontSize ?? 16;
  const mainHeading = allIn(main).filter(isHeading).toSorted((a, b) => sizeOf(b) - sizeOf(a))[0];

  const looksOf = (node: DesignNode, first: readonly Declaration[] = []) => [...first, ...declarationsOf(node, urlOf), ...(more.get(node) ?? [])];
  const startOf = (tag: string, node: DesignNode, declarations: readonly Declaration[], attributes = "") => {
    const className = classFor(node, declarations);
    return `<${tag}${className && ` class="${className}"`}${attributes}>`;
  };

  function wordsIn({ text = "", children }: DesignNode, families: string, lineBreak: string): string {
    return children?.map((id) => {
      const inner = design.nodes[id]!;
      const own = inner.children ? families : familiesFor(inner.fonts, withEmoji);
      const declarations: Declaration[] = [...(own === families ? [] : [["font-family", own] as Declaration]), ...declarationsOf(inner, urlOf)];
      const words = wordsIn(inner, own, lineBreak);
      return declarations.length ? `${startOf("span", inner, declarations)}${words}</span>` : words;
    }).join("") ?? escaped(text).replace(/\r?\n/g, lineBreak);
  }

  function textOf(node: DesignNode, isInButton: boolean): string {
    const families = familiesFor(node.fonts, withEmoji);
    const tag = isInButton ? "span" : !isHeading(node) ? "p" : node === mainHeading ? "h1" : "h2";
    const own: Declaration[] = families === familiesFor(undefined, withEmoji) ? [] : [["font-family", families]];
    return `${startOf(tag, node, looksOf(node, own))}${wordsIn(node, families, lookOf(node).whiteSpace === "nowrap" ? " " : "<br>")}</${tag}>`;
  }

  function boxOf(placed: PlacedNode, first: readonly Declaration[], tag: string): string {
    const { node, children } = placed;
    const start = startOf(tag, node, looksOf(node, first), tag === "button" ? ' type="button"' : "");
    const inside = children.map((child) => `${indented(elementOf(child, tag === "button"), "  ")}\n`).join("");
    return `${start}${inside && `\n${inside}`}</${tag}>`;
  }

  function elementOf(placed: PlacedNode, isInButton: boolean): string {
    const { node, children } = placed;
    switch (node.type) {
      case "text": return textOf(node, isInButton);
      case "image": {
        const src = lookOf(node).src!, url = urlOf(src);
        return startOf("img", node, looksOf(node), ` src="${url}"${pixelsAcross[src] ? ` srcset="${url} ${pixelsAcross[src]}w" sizes="${imageSize(src).w}px"` : ""} alt="${escaped(node.name ?? "")}"`);
      }
      case "icon": case "path": {
        const className = classFor(node, looksOf(node));
        return svgOf(node, { color: "currentColor", attributes: `${className && `class="${className}" `}aria-hidden="true"` });
      }
      default: return boxOf(placed, children.length && !lookOf(node).display ? [["display", "flex"]] : [], isPlainButton(placed) ? "button" : LANDMARKS.get(node.name?.trim().toLowerCase() ?? "") ?? "div");
    }
  }

  const own = new Set(declarationsOf(main.node, urlOf).map(([property]) => property));
  return { body: boxOf(main, around.filter(([property]) => !own.has(property)), "main"), rules };
}

const documentOf = (title: string, css: readonly string[], body: string) => `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escaped(title)}</title>
  <link rel="stylesheet" href="${STYLES_FILE}">
  <style>
${indented(css.join("\n\n"), "    ")}
  </style>
</head>
<body>
${body}
</body>
</html>
`;

export function pageOf(design: Design, screen: PlacedNode, options: PageOptions): string {
  const { body, rules } = written(design, { ...screen, node: withoutItsPlaceOnTheCanvas(screen.node) }, AROUND_A_SCREEN, options);
  const sheetHeight = Math.floor(screen.h);
  const sheet = [
    ruleOf("@page", [["size", `${Math.ceil(screen.w)}px ${sheetHeight}px`], ["margin", "0"]]),
    ...(sheetHeight < screen.h ? [`@media print {\n${indented(ruleOf("main", [["max-height", `${sheetHeight}px`]]), "  ")}\n}`] : []),
  ];
  return documentOf(screen.node.name ?? design.name, [...sheet, ...rules], body);
}

export interface Sheet { css: string[]; html: string }

const PIXELS_PER_POINT = 96 / 72;
const MOST_ADDED_TO_PAPER = 0.12, STILL_THE_SAME_PAPER = 0.4;
/** Chrome 153 rounds paper to whole points and then to 1/300 inch. A Screen that kept its own size would have a white line or the next Screen at its edge. */
function onPaper(pixels: number) {
  const points = Math.round(pixels / PIXELS_PER_POINT);
  return { page: `${(points + STILL_THE_SAME_PAPER) * PIXELS_PER_POINT}px`, scale: ((points + MOST_ADDED_TO_PAPER) * PIXELS_PER_POINT) / pixels };
}

export function sheetOf(design: Design, screen: PlacedNode, { w, h, nth }: { w: number; h: number; nth: number }, options: PageOptions): Sheet {
  const [across, down] = [onPaper(w), onPaper(h)];
  const filling: Declaration[] = [["display", "flex"], ["width", "max-content"], ["transform", `scale(${across.scale}, ${down.scale})`], ["transform-origin", "0 0"]];
  const { body, rules } = written(design, { ...screen, node: withoutItsPlaceOnTheCanvas(screen.node) }, filling, options, `s${nth}-`);
  const name = `sheet-${nth}`;
  return {
    css: [ruleOf(`@page ${name}`, [["size", `${across.page} ${down.page}`], ["margin", "0"]]), ruleOf(`.${name}`, [["page", name], ["width", across.page], ["height", down.page], ["contain", "strict"]]), ...rules],
    html: `<section class="${name}">\n${body}\n</section>`,
  };
}

export const bookOf = (title: string, sheets: readonly Sheet[]): string => documentOf(title, sheets.flatMap(({ css }) => css), sheets.map(({ html }) => html).join("\n"));
