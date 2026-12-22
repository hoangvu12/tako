import type { Design, DesignNode } from "../../design/design.ts";
import { DESIGN_PROPERTIES, type DesignProperty } from "../../design/properties.ts";
import { DEFAULT_FONT, FONT_FILES, fontStack } from "../fonts.ts";
import type { DesignValues } from "../values.ts";

const PLAIN = new Set<DesignProperty>(["flexGrow", "flexShrink", "aspectRatio", "zIndex", "gridColumn", "gridRow", "opacity", "fontWeight", "lineHeight"]);
const PLACES_ITS_CHILDREN = "position: relative; z-index: 0;";
const NODE = `${PLACES_ITS_CHILDREN} box-sizing: border-box;`;
const FRAME = `${NODE} display: flex;`;
const TEXT = `${NODE} white-space: pre-wrap; overflow-wrap: break-word; font-optical-sizing: none;`;

const css = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const families = (font: DesignValues["fontFamily"]) => `font-family: ${fontStack(font ?? DEFAULT_FONT).map((file) => `'${file}'`).join(", ")};`;

function own(node: DesignNode): string[] {
  return (Object.keys(DESIGN_PROPERTIES) as DesignProperty[]).filter((name) => node[name] !== undefined).map((name) => {
    if (name === "fontFamily") return families((node as DesignValues).fontFamily);
    if (name === "lineClamp") return `display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: ${node[name]}; overflow: hidden;`;
    return `${css(name)}: ${typeof node[name] === "number" && !PLAIN.has(name) ? `${node[name]}px` : node[name]};`;
  });
}

export function htmlOf(design: Design, urlOf: (fontFile: string) => string): string {
  const words = ({ text, children }: DesignNode): string => children?.map((id) => {
    const inner = design.nodes[id]!;
    return `<span style="${own(inner).join(" ")}">${words(inner)}</span>`;
  }).join("") ?? escaped(text ?? "");

  const element = (id: string, more = ""): string => {
    const node = design.nodes[id]!;
    const start = node.type === "text" ? `${TEXT} ${families(undefined)}` : FRAME;
    return `<div id="${id}" style="${[start, ...own(node)].join(" ")}${more}">${node.type === "text" ? words(node) : (node.children ?? []).map((child) => element(child)).join("")}</div>`;
  };
  const faces = FONT_FILES.map((file) => `@font-face { font-family: '${file}'; src: url('${urlOf(file)}'); font-weight: 100 900; }`);
  return `<style>body { margin: 0; } ${faces.join(" ")}</style>${design.screens.map((id) => element(id, " position: absolute; overflow: hidden;")).join("")}`;
}
