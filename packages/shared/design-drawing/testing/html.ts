import type { Design, DesignNode } from "../../design/design.ts";
import { DESIGN_PROPERTIES, type DesignProperty } from "../../design/properties.ts";
import { filesOf, imageOfLayer } from "../files.ts";
import { fontFiles, INTER } from "../fonts.ts";
import type { DesignValues } from "../values.ts";

type UrlOf = (file: string) => string;

const PLAIN = new Set<DesignProperty>(["flexGrow", "flexShrink", "aspectRatio", "zIndex", "gridColumn", "gridRow", "opacity", "fontWeight", "lineHeight"]);
const BACKGROUND = ["background", "backgroundImage", "backgroundSize", "backgroundPosition", "backgroundRepeat"] as const;
const ON_THE_SHAPE = ["fill", "fillRule", "stroke", "strokeWidth", "strokeLinecap", "strokeLinejoin"] as const;
const WRITTEN_ELSEWHERE = new Set<DesignProperty>([...BACKGROUND, ...ON_THE_SHAPE, "fontFamily", "src", "icon", "d", "viewBox"]);
const PLACES_ITS_CHILDREN = "position: relative; z-index: 0;";
const NODE = `${PLACES_ITS_CHILDREN} box-sizing: border-box;`;
const FRAME = `${NODE} display: flex;`;
const TEXT = `${NODE} white-space: pre-wrap; overflow-wrap: break-word; font-optical-sizing: none;`;
const LINES = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';

const css = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const families = ({ fonts }: DesignNode) => `font-family: ${[...new Set([...fontFiles(fonts), INTER])].map((file) => `'${file}'`).join(", ")};`;

function own(node: DesignNode): string[] {
  return (Object.keys(DESIGN_PROPERTIES) as DesignProperty[]).filter((name) => node[name] !== undefined && !WRITTEN_ELSEWHERE.has(name)).map((name) => {
    if (name === "lineClamp") return `display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: ${node[name]}; overflow: hidden;`;
    return `${css(name)}: ${typeof node[name] === "number" && !PLAIN.has(name) ? `${node[name]}px` : node[name]};`;
  });
}

function backgroundOf(node: DesignNode, urlOf: UrlOf): string[] {
  const { background, backgroundImage, backgroundPosition = "0% 0%", backgroundSize = "auto", backgroundRepeat = "repeat" } = node as DesignValues;
  const image = backgroundImage && `url('${urlOf(imageOfLayer(backgroundImage))}') ${backgroundPosition} / ${backgroundSize} ${backgroundRepeat}`;
  const layers = [image, background].filter(Boolean);
  return layers.length ? [`background: ${layers.join(", ")};`] : [];
}

function svgOf({ type, outline, ...node }: DesignNode): string {
  const { icon, color = "#000000", strokeWidth = 2, d, viewBox } = node as DesignValues;
  const looks = ON_THE_SHAPE.filter((name) => node[name] !== undefined).map((name) => `${css(name)}="${node[name]}"`).join(" ");
  const [view, w, h, shape] = type === "path" ? [viewBox!, ...viewBox!.split(" ").slice(2), `<path d="${d}" ${looks}/>`]
    : icon!.startsWith("lucide:") ? ["0 0 24 24", "24", "24", `<path d="${outline}" ${LINES} stroke="${color}" stroke-width="${strokeWidth}"/>`]
    : ["0 0 256 256", "24", "24", `<path d="${outline}" fill="${color}"/>`];
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" width="${w}" height="${h}">${shape}</svg>`)}`;
}

export function htmlOf(design: Design, urlOf: UrlOf): string {
  const words = ({ text, children }: DesignNode): string => children?.map((id) => {
    const inner = design.nodes[id]!;
    return `<span style="${[...(inner.children ? [] : [families(inner)]), ...own(inner)].join(" ")}">${words(inner)}</span>`;
  }).join("") ?? escaped(text ?? "");

  const element = (id: string, more = ""): string => {
    const node = design.nodes[id]!;
    const start = (first: string) => `id="${id}" style="${[first, ...backgroundOf(node, urlOf), ...own(node)].join(" ")}${more}"`;
    switch (node.type) {
      case "text": return `<div ${start(`${TEXT} ${families(node)}`)}>${words(node)}</div>`;
      case "image": return `<img src="${urlOf((node as DesignValues).src!)}" ${start(NODE)}>`;
      case "icon": case "path": return `<img src="${svgOf(node)}" ${start(NODE)}>`;
      case "frame": return `<div ${start(FRAME)}>${(node.children ?? []).map((child) => element(child)).join("")}</div>`;
    }
  };
  const fonts = new Set([INTER, ...Object.values(design.nodes).flatMap(filesOf).filter((file) => file.endsWith(".woff2"))]);
  const faces = [...fonts].map((file) => `@font-face { font-family: '${file}'; src: url('${urlOf(file)}'); font-weight: 100 900; font-style: ${/-italic|Italic/.test(file) ? "italic" : "normal"}; }`);
  return `<style>body { margin: 0; } ${faces.join(" ")}</style>${design.screens.map((id) => element(id, " position: absolute; overflow: hidden;")).join("")}`;
}
