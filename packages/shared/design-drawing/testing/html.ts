import type { Design, DesignNode } from "../../design/design.ts";
import { DESIGN_PROPERTIES, type DesignProperty } from "../../design/properties.ts";
import { DEFAULT_FONT, FONT_FILES, fontStack } from "../fonts.ts";
import type { DesignValues } from "../values.ts";

const PLAIN = new Set<DesignProperty>(["flexGrow", "fontWeight", "lineHeight"]);
const FRAME = "display: flex; box-sizing: border-box;";
const TEXT = "white-space: pre-wrap; overflow-wrap: break-word; font-optical-sizing: none;";

const css = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function styleOf(node: DesignNode): string {
  const own = (Object.keys(DESIGN_PROPERTIES) as DesignProperty[]).filter((name) => node[name] !== undefined && name !== "fontFamily")
    .map((name) => `${css(name)}: ${typeof node[name] === "number" && !PLAIN.has(name) ? `${node[name]}px` : node[name]};`);
  const family = fontStack((node as DesignValues).fontFamily ?? DEFAULT_FONT).map((file) => `'${file}'`).join(", ");
  return [node.type === "text" ? `${TEXT} font-family: ${family};` : FRAME, ...own].join(" ");
}

export function htmlOf(design: Design, urlOf: (fontFile: string) => string): string {
  const element = (id: string, more = ""): string => {
    const node = design.nodes[id]!;
    return `<div id="${id}" style="${styleOf(node)}${more}">${node.type === "text" ? escaped(node.text ?? "") : (node.children ?? []).map((child) => element(child)).join("")}</div>`;
  };
  const faces = FONT_FILES.map((file) => `@font-face { font-family: '${file}'; src: url('${urlOf(file)}'); font-weight: 100 900; }`);
  return `<style>body { margin: 0; } ${faces.join(" ")}</style>${design.screens.map((id) => element(id, " position: absolute; overflow: hidden;")).join("")}`;
}
