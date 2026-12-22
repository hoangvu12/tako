import type { DesignNode } from "../../design/design.ts";
import { DESIGN_PROPERTIES, type DesignProperty } from "../../design/properties.ts";
import { imageOfLayer } from "../files.ts";
import type { DesignValues } from "../values.ts";

export type Declaration = [property: string, value: string];
export type UrlOf = (file: string) => string;

const WITHOUT_UNIT = new Set<DesignProperty>(["flexGrow", "flexShrink", "aspectRatio", "zIndex", "gridColumn", "gridRow", "opacity", "fontWeight", "lineHeight", "strokeWidth"]);
const BACKGROUND = ["background", "backgroundImage", "backgroundSize", "backgroundPosition", "backgroundRepeat"] as const;
const ON_THE_SHAPE = ["fill", "fillRule", "stroke", "strokeWidth", "strokeLinecap", "strokeLinejoin"] as const;
const WRITTEN_ELSEWHERE = new Set<DesignProperty>([...BACKGROUND, ...ON_THE_SHAPE, "fontFamily", "src", "icon", "d", "viewBox"]);

const cssName = (property: string) => property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const cssText = (property: DesignProperty, value: string | number) => (typeof value === "number" && value !== 0 && !WITHOUT_UNIT.has(property) ? `${value}px` : String(value));

const clampedTo = (lines: string): Declaration[] => [["display", "-webkit-box"], ["-webkit-box-orient", "vertical"], ["-webkit-line-clamp", lines], ["overflow", "hidden"]];

function backgroundOf(node: DesignNode, urlOf: UrlOf): Declaration[] {
  const { background, backgroundImage, backgroundPosition = "0% 0%", backgroundSize = "auto", backgroundRepeat = "repeat" } = node as DesignValues;
  const image = backgroundImage && `url("${urlOf(imageOfLayer(backgroundImage))}") ${backgroundPosition} / ${backgroundSize} ${backgroundRepeat}`;
  const layers = [image, background].filter(Boolean);
  return layers.length ? [["background", layers.join(", ")]] : [];
}

/** What a node says about its look, in CSS. Its font files, and the shape of an icon or a path, are written elsewhere. */
export function declarationsOf(node: DesignNode, urlOf: UrlOf): Declaration[] {
  const own = (Object.keys(DESIGN_PROPERTIES) as DesignProperty[]).filter((property) => node[property] !== undefined && !WRITTEN_ELSEWHERE.has(property));
  return [
    ...own.flatMap((property): Declaration[] => (property === "lineClamp" ? clampedTo(String(node[property])) : [[cssName(property), cssText(property, node[property]!)]])),
    ...backgroundOf(node, urlOf),
  ];
}

const LINES = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';

function shapeOf({ type, outline, ...node }: DesignNode, color: string) {
  const { icon, strokeWidth = 2, d, viewBox } = node as DesignValues;
  if (type === "path") {
    const looks = ON_THE_SHAPE.filter((property) => node[property] !== undefined).map((property) => `${cssName(property)}="${node[property]}"`).join(" ");
    const [, , w, h] = viewBox!.split(" ");
    return { viewBox, w, h, outline: d, looks };
  }
  return icon!.startsWith("lucide:")
    ? { viewBox: "0 0 24 24", w: 24, h: 24, outline, looks: `${LINES} stroke="${color}" stroke-width="${strokeWidth}"` }
    : { viewBox: "0 0 256 256", w: 24, h: 24, outline, looks: `fill="${color}"` };
}

export function svgOf(node: DesignNode, { color, attributes }: { color: string; attributes: string }): string {
  const { viewBox, w, h, outline, looks } = shapeOf(node, color);
  return `<svg${[attributes, `viewBox="${viewBox}" width="${w}" height="${h}"`, looks].filter(Boolean).map((some) => ` ${some}`).join("")}><path d="${outline}"/></svg>`;
}
