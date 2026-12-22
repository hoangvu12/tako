import type { Design, DesignNode } from "../../design/design.ts";
import { DESIGN_PROPERTIES, type DesignProperty } from "../../design/properties.ts";
import { filesOf, imageOfLayer } from "../files.ts";
import { fontFiles, INTER } from "../fonts.ts";
import type { DesignValues } from "../values.ts";

type UrlOf = (file: string) => string;

const PLAIN = new Set<DesignProperty>(["flexGrow", "fontWeight", "lineHeight"]);
const NOT_CSS = new Set<DesignProperty>(["fontFamily", "src", "icon", "d", "viewBox"]);
const FRAME = "display: flex; box-sizing: border-box;";
const TEXT = "white-space: pre-wrap; overflow-wrap: break-word; font-optical-sizing: none;";
const LINES = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';

const css = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function valueOf(node: DesignNode, name: DesignProperty, urlOf: UrlOf): string {
  const value = node[name]!;
  if (name === "backgroundImage") return `url('${urlOf(imageOfLayer(String(value)))}')`;
  return typeof value === "number" && !PLAIN.has(name) ? `${value}px` : String(value);
}

function styleOf(node: DesignNode, urlOf: UrlOf): string {
  const own = (Object.keys(DESIGN_PROPERTIES) as DesignProperty[]).filter((name) => node[name] !== undefined && !NOT_CSS.has(name))
    .map((name) => `${css(name)}: ${valueOf(node, name, urlOf)};`);
  const family = [...new Set([...fontFiles(node.fonts), INTER])].map((file) => `'${file}'`).join(", ");
  return [...(node.type === "text" ? [`${TEXT} font-family: ${family};`] : node.type === "frame" ? [FRAME] : []), ...own].join(" ");
}

function iconInside({ icon, outline, strokeWidth }: DesignNode): string {
  return String(icon).startsWith("lucide:") ? `<path d="${outline}" ${LINES} ${strokeWidth === undefined ? 'stroke-width="2"' : ""}/>` : `<path d="${outline}" fill="currentColor"/>`;
}

/** An <svg> has no size of its own; once it has a width, its height follows its view box. */
const sizeOf = ({ width, height }: DesignNode, w: string, h: string) => (width === undefined && height === undefined ? `width="${w}" height="${h}"` : "");

export function htmlOf(design: Design, urlOf: UrlOf): string {
  const element = (id: string, more = ""): string => {
    const node = design.nodes[id]!;
    const { src, d, viewBox = "" } = node as DesignValues;
    const start = `id="${id}" style="${styleOf(node, urlOf)}${more}"`;
    switch (node.type) {
      case "text": return `<div ${start}>${escaped(node.text ?? "")}</div>`;
      case "image": return `<img src="${urlOf(src!)}" ${start}>`;
      case "icon": return `<svg viewBox="${String(node.icon).startsWith("lucide:") ? "0 0 24 24" : "0 0 256 256"}" ${sizeOf(node, "24", "24")} ${start}>${iconInside(node)}</svg>`;
      case "path": return `<svg viewBox="${viewBox}" ${sizeOf(node, viewBox.split(" ")[2]!, viewBox.split(" ")[3]!)} ${start}><path d="${d}"/></svg>`;
      case "frame": return `<div ${start}>${(node.children ?? []).map((child) => element(child)).join("")}</div>`;
    }
  };
  const fonts = new Set([INTER, ...Object.values(design.nodes).flatMap(filesOf).filter((file) => file.endsWith(".woff2"))]);
  const faces = [...fonts].map((file) => `@font-face { font-family: '${file}'; src: url('${urlOf(file)}'); font-weight: 100 900; }`);
  return `<style>body { margin: 0; } ${faces.join(" ")}</style>${design.screens.map((id) => element(id, " position: absolute; overflow: hidden;")).join("")}`;
}
