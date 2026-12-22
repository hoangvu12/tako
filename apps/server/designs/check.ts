import type { DesignNodeType } from "../../../packages/shared/design/design.ts";
import { MEDIA_PLACES, MEDIA_VALUE_KINDS, NEEDED, type MediaValueKind } from "../../../packages/shared/design/media-properties.ts";
import { DESIGN_PROPERTIES, type DesignProperty, type DesignValueKind } from "../../../packages/shared/design/properties.ts";
import { closeNames } from "../close-names.ts";
import { cssColor } from "./color.ts";
import { mediaHint, mediaValue, type BlockImages } from "./media-values.ts";

export type NodePlace = "screen" | DesignNodeType;

const ONLY_ON: Partial<Record<DesignProperty, readonly NodePlace[]>> = {
  left: ["screen"], top: ["screen"],
  ...Object.fromEntries((["flexDirection", "justifyContent", "alignItems", "gap", "padding", "background"] as const)
    .map((property) => [property, ["screen", "frame"]])),
  borderRadius: ["screen", "frame", "image"],
  ...Object.fromEntries((["fontFamily", "fontSize", "fontWeight", "lineHeight", "textAlign"] as const)
    .map((property) => [property, ["text"]])),
  color: ["text", "icon"],
  ...MEDIA_PLACES,
};
const WHOSE = { screen: "a Screen", frame: "a frame", text: "a text", image: "an image", icon: "an icon", path: "a path" };
const PROPERTIES = Object.keys(DESIGN_PROPERTIES) as DesignProperty[];

export const placeOf = (type: DesignNodeType, onCanvas: boolean): NodePlace => (type === "frame" && onCanvas ? "screen" : type);

export const oneOf = (type: DesignNodeType): string => WHOSE[type];

export const isNodeType = (type: unknown): type is DesignNodeType => type !== "screen" && Object.hasOwn(WHOSE, String(type));

export const neededBy = (type: DesignNodeType): readonly string[] => (NEEDED as Partial<Record<DesignNodeType, readonly string[]>>)[type] ?? [];

export const fits = (property: DesignProperty, place: NodePlace): boolean => ONLY_ON[property]?.includes(place) ?? true;

export const isProperty = (name: string): name is DesignProperty => Object.hasOwn(DESIGN_PROPERTIES, name);

export function allowedFor(place: NodePlace): string {
  return `${WHOSE[place][0]!.toUpperCase()}${WHOSE[place].slice(1)} takes ${PROPERTIES.filter((property) => fits(property, place)).join(", ")}.`;
}

const list = (words: readonly string[], join: string) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${join} ${words.at(-1)}`);
const quoted = (words: readonly string[]) => words.map((word) => JSON.stringify(word));

function meant(wanted: string, names: readonly string[]): string {
  const [closest] = wanted.length > 2 ? closeNames(wanted, names, 1) : [];
  return closest ? ` Did you mean ${JSON.stringify(closest)}?` : "";
}

const NOT_A_PROPERTY = new Map([
  ["style", "There is no style object: each property goes on the node itself."],
  ["id", "The server gives each node its id: keep what Insert returns."],
]);

export function nameProblem(name: string, place: NodePlace): string | null {
  if (!isProperty(name)) {
    const why = NOT_A_PROPERTY.get(name);
    if (why) return `has "${name}". ${why}`;
    return `has "${name}", which isn't supported.${meant(name, PROPERTIES.filter((property) => fits(property, place)))}`;
  }
  if (fits(name, place)) return null;
  const owners = list(ONLY_ON[name]!.map((owner) => WHOSE[owner]), "or");
  return `has "${name}", which only ${owners} takes.${place === "text" ? " Put the text in a frame that has it." : ""}`;
}

const PIXELS = /^(-?(?:\d+\.?\d*|\.\d+))(?:px)?$/;
const PERCENT = /^(?:\d+\.?\d*|\.\d+)%$/;

function pixels(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const match = typeof value === "string" ? PIXELS.exec(value.trim()) : null;
  return match ? Number(match[1]) : null;
}

const positive = (value: number | null): number | null => (value !== null && value >= 0 ? value : null);

function lengths(value: unknown): string | number | null {
  const parts = typeof value === "string" ? value.trim().split(/\s+/).map(pixels) : [pixels(value)];
  if (parts.length > 4 || parts.some((part) => positive(part) === null)) return null;
  return parts.length === 1 ? parts[0]! : parts.map((part) => `${part}px`).join(" ");
}

function size(value: unknown): string | number | null {
  if (typeof value === "string" && (value === "auto" || PERCENT.test(value))) return value;
  return positive(pixels(value));
}

const isMedia = (kind: DesignValueKind): kind is MediaValueKind => typeof kind === "string" && Object.hasOwn(MEDIA_VALUE_KINDS, kind);

const ACCEPTS: Record<Extract<DesignValueKind, string>, string> = {
  ...MEDIA_VALUE_KINDS,
  size: 'a number of pixels, a percentage such as "50%", or "auto"',
  length: "a number of pixels",
  lengths: 'a number of pixels, or two to four such as "12px 24px"',
  number: "a number",
  color: 'a CSS colour such as "#1f2937"',
};

const AN_IMAGE_GOES = " An image goes in backgroundImage.";
const SHOWN_CHARS = 100;

function shown(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}...` : text;
}

function hint(property: DesignProperty, kind: DesignValueKind, value: unknown): string {
  if (isMedia(kind)) return mediaHint(kind, value);
  if (typeof value !== "string") return "";
  if (property === "background" && value.includes("url(")) return AN_IMAGE_GOES;
  return typeof kind === "string" ? "" : meant(value, kind);
}

export function checkedValue(property: DesignProperty, value: unknown, images: BlockImages): { value: string | number } | { problem: string } {
  const kind: DesignValueKind = DESIGN_PROPERTIES[property];
  const anywhere = property === "left" || property === "top";
  const read = (): string | number | null => {
    if (typeof kind !== "string") return kind.includes(value as string) ? value as string : null;
    if (isMedia(kind)) return mediaValue(kind, value, images);
    switch (kind) {
      case "size": return size(value);
      case "length": return anywhere ? pixels(value) : positive(pixels(value));
      case "lengths": return lengths(value);
      case "number": return positive(typeof value === "string" && value.trim().endsWith("px") ? null : pixels(value));
      case "color": return typeof value === "string" ? cssColor(value) : null;
    }
  };
  const stored = read();
  if (stored !== null) return { value: stored };
  const accepts = typeof kind === "string" ? `${ACCEPTS[kind]}${kind === "length" && !anywhere || kind === "number" ? ", 0 or more" : ""}` : list(quoted(kind), "or");
  return { problem: `has ${property}: ${shown(value)}. It takes ${accepts}.${hint(property, kind, value)}` };
}
