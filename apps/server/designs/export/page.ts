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

function createClasses() {
  const unique = createUniqueNames(), names = new Map<string, string>(), rules: string[] = [];
  return {
    rules,
    classFor(node: DesignNode, declarations: readonly Declaration[]): string {
      const same = JSON.stringify(declarations), known = names.get(same);
      if (known || !declarations.length) return known ?? "";
      const name = webName(node.name, node.type), selector = unique(/^\d/.test(name) ? `${node.type}-${name}` : name);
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

export function pageOf(design: Design, screen: PlacedNode, { reachOf, urlOf, pixelsAcross, withEmoji }: PageOptions): string {
  const main: PlacedNode = { ...screen, node: withoutItsPlaceOnTheCanvas(screen.node) };
  const { rules, classFor } = createClasses();
  const more = inPaintOrder(main, reachOf);
  const sizeOf = (node: DesignNode) => lookOf(node).fontSize ?? 16;
  const mainHeading = allIn(screen).filter(isHeading).toSorted((a, b) => sizeOf(b) - sizeOf(a))[0];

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
      case "frame": return boxOf(placed, children.length && !lookOf(node).display ? [["display", "flex"]] : [], isPlainButton(placed) ? "button" : LANDMARKS.get(node.name?.trim().toLowerCase() ?? "") ?? "div");
    }
  }

  const own = new Set(declarationsOf(main.node, urlOf).map(([property]) => property));
  const sheetHeight = Math.floor(screen.h);
  const sheet = [
    ruleOf("@page", [["size", `${Math.ceil(screen.w)}px ${sheetHeight}px`], ["margin", "0"]]),
    ...(sheetHeight < screen.h ? [`@media print {\n${indented(ruleOf("main", [["max-height", `${sheetHeight}px`]]), "  ")}\n}`] : []),
  ];
  const body = boxOf(main, AROUND_A_SCREEN.filter(([property]) => !own.has(property)), "main");

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escaped(screen.node.name ?? design.name)}</title>
  <link rel="stylesheet" href="${STYLES_FILE}">
  <style>
${indented([...sheet, ...rules].join("\n\n"), "    ")}
  </style>
</head>
<body>
${body}
</body>
</html>
`;
}
