import type { Design, DesignNode } from "../../design/design.ts";
import { declarationsOf, svgOf, type UrlOf } from "../css/declarations.ts";
import { filesOf } from "../files.ts";
import { fontFiles, INTER, isLatinSlice } from "../fonts.ts";
import type { DesignValues } from "../values.ts";

const PLACES_ITS_CHILDREN = "position: relative; z-index: 0;";
const NODE = `${PLACES_ITS_CHILDREN} box-sizing: border-box;`;
const FRAME = `${NODE} display: flex;`;
const TEXT = `${NODE} white-space: pre-wrap; overflow-wrap: break-word; font-optical-sizing: none;`;

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const families = ({ fonts }: DesignNode) => `font-family: ${[...new Set([...fontFiles(fonts), INTER])].map((file) => `'${file}'`).join(", ")};`;

const WITHOUT_LOOSE_ACCENTS = " unicode-range: U+0-2FF, U+370-FFFF;";

export function htmlOf(design: Design, urlOf: UrlOf): string {
  const own = (node: DesignNode) => declarationsOf(node, urlOf).map(([property, value]) => `${property}: ${value.replaceAll('"', "'")};`);
  const imageOf = (node: DesignNode) => `data:image/svg+xml,${encodeURIComponent(svgOf(node, { color: (node as DesignValues).color ?? "#000000", attributes: 'xmlns="http://www.w3.org/2000/svg"' }))}`;

  const words = ({ text, children }: DesignNode): string => children?.map((id) => {
    const inner = design.nodes[id]!;
    return `<span style="${[...(inner.children ? [] : [families(inner)]), ...own(inner)].join(" ")}">${words(inner)}</span>`;
  }).join("") ?? escaped(text ?? "");

  const element = (id: string, more = ""): string => {
    const node = design.nodes[id]!;
    const start = (first: string) => `id="${id}" style="${[first, ...own(node)].join(" ")}${more}"`;
    switch (node.type) {
      case "text": return `<div ${start(`${TEXT} ${families(node)}`)}>${words(node)}</div>`;
      case "image": return `<img src="${urlOf((node as DesignValues).src!)}" ${start(NODE)}>`;
      case "icon": case "path": return `<img src="${imageOf(node)}" ${start(NODE)}>`;
      default: return `<div ${start(FRAME)}>${(node.children ?? []).map((child) => element(child)).join("")}</div>`;
    }
  };
  const fonts = new Set([INTER, ...Object.values(design.nodes).flatMap(filesOf).filter((file) => file.endsWith(".woff2"))]);
  const faces = [...fonts].map((file) => `@font-face { font-family: '${file}'; src: url('${urlOf(file)}'); font-weight: 100 900; font-style: ${/-italic|Italic/.test(file) ? "italic" : "normal"};${isLatinSlice(file) ? WITHOUT_LOOSE_ACCENTS : ""} }`);
  return `<style>body { margin: 0; } ${faces.join(" ")}</style>${design.screens.map((id) => element(id, " position: absolute; overflow: hidden;")).join("")}`;
}
