import type { DesignNodeType, DesignStyle, DesignVariables, DrawnNodeType } from "../../../packages/shared/design/design.ts";
import { DESIGN_PROPERTIES, DESIGN_PROPERTY_PLACES, DESIGN_VALUE_KINDS, isProperty, NEEDED, type DesignPlace, type DesignProperty, type DesignValueKind } from "../../../packages/shared/design/properties.ts";
import { cssValue } from "../../../packages/shared/design/values.ts";
import { usesVariables, variablesIn, withVariables } from "../../../packages/shared/design/variables.ts";
import { closeNames } from "../close-names.ts";
import { withCopies, type BlockImages } from "./block-images.ts";
import { iconsLike } from "./icons.ts";
import { SHORTHANDS, type Changes } from "./shorthands.ts";
import { storedWith } from "./values.ts";
import { familiesLike } from "./web-fonts.ts";

const WHOSE: Record<DesignPlace, string> = {
  screen: "a Screen", frame: "a frame", text: "a text", innerText: "a text inside a text", image: "an image", icon: "an icon", path: "a path",
};
const DRAWN_TYPES = ["frame", "text", "image", "icon", "path"] as const satisfies readonly DrawnNodeType[];
const NODE_TYPES: readonly DesignNodeType[] = [...DRAWN_TYPES, "part"];
const SHOWN_CHARS = 100;
const PROPERTIES = Object.keys(DESIGN_PROPERTIES) as DesignProperty[];

export interface Known { images: BlockImages; variables: DesignVariables }

export function placeOf(type: DrawnNodeType, parentType: DesignNodeType | null): DesignPlace {
  if (type === "text") return parentType === "text" ? "innerText" : "text";
  return type === "frame" && !parentType ? "screen" : type;
}

export const isNodeType = (type: unknown): type is DesignNodeType => (NODE_TYPES as readonly unknown[]).includes(type);

export const oneOf = (type: DesignNodeType): string => (type === "part" ? "a placement" : WHOSE[type]);

export const fits = (property: DesignProperty, place: DesignPlace): boolean => DESIGN_PROPERTY_PLACES[property].includes(place);

const placesOf = (name: string): readonly DesignPlace[] | null => {
  const property = isProperty(name) ? name : SHORTHANDS.get(name)?.storedAs[0];
  return property ? DESIGN_PROPERTY_PLACES[property] : null;
};
const namesFor = (place: DesignPlace): string[] => [...PROPERTIES, ...SHORTHANDS.keys()].filter((name) => placesOf(name)!.includes(place));

export function allowedFor(place: DesignPlace): string {
  return `${WHOSE[place][0]!.toUpperCase()}${WHOSE[place].slice(1)} takes ${PROPERTIES.filter((property) => fits(property, place)).join(", ")}.`;
}

export const list = (words: readonly string[], join: string) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${join} ${words.at(-1)}`);
const quoted = (words: readonly string[]) => words.map((word) => JSON.stringify(word));

export const TYPES_OF_NODES = list(quoted(NODE_TYPES), "or");

export function meant(wanted: string, names: readonly string[]): string {
  const [closest] = wanted.length > 2 ? closeNames(wanted, names, 1) : [];
  return closest ? ` Did you mean ${JSON.stringify(closest)}?` : "";
}

function ownersOf(places: readonly DesignPlace[], asked: DesignPlace): string {
  if (asked === "innerText" && places.includes("text")) return "the text around it";
  const frames = places.includes("frame") ? [places.includes("screen") ? "a frame" : "a frame inside a Screen"] : places.includes("screen") ? ["a Screen"] : [];
  return list([...frames, ...DRAWN_TYPES.filter((type) => type !== "frame" && places.includes(type)).map(oneOf)], "or");
}

const WHAT_WORKS_INSTEAD: ReadonlyArray<[names: RegExp, instead: string]> = [
  [/^style$/, "There is no style object: each property goes on the node itself."],
  [/^id$/, "The server gives each node its id: keep what Insert returns."],
  [/^(part|changes)$/, 'Only a placement of a Shared part takes it: { type: "part", part: "Button", changes: { Label: { text: "Save" } } }.'],
  [/^--/, 'Named values belong to the whole Design: SetVariables({ "--accent": "#e4572e" }).'],
  [/^(animation|transition|willChange)/, "Nothing moves in a Design: draw the moment to show."],
  [/^@/, "A Design has no media queries: draw a Screen for each size."],
  [/^&?:/, "A Design has no pseudo-classes: draw that state, or that part, as a node of its own."],
  [/^(cursor|pointerEvents|userSelect|scroll.*|resize)$/, "A Design is only looked at: leave it out."],
  [/^border(Color|Width|Style)$/, 'Write the whole border, such as border: "1px solid #e5e7eb".'],
  [/^outline/, 'Use border, or boxShadow: "0 0 0 2px #2563eb" for a line around it.'],
  [/^(textOverflow|WebkitLineClamp|WebkitBoxOrient|wordBreak|overflowWrap)$/, "A text breaks between words by itself; lineClamp ends it with … after that many lines."],
  [/^(overflowX|overflowY)$/, 'Use overflow: "hidden".'],
  [/^(backgroundClip|WebkitBackgroundClip|WebkitTextFillColor)$/, "Letters have one colour: use color."],
  [/^float$/, 'Use a frame with flexDirection: "row".'],
  [/^visibility$/, "Delete what isn't shown, or use opacity."],
  [/^boxSizing$/, "Leave it out: a size always includes padding and border."],
];

const HAS_NO_FRAME_AROUND_IT = new Set<DesignPlace>(["screen", "innerText"]);

export function nameProblem(name: string, place: DesignPlace): { problem: string; listAllowed: boolean } | null {
  const places = placesOf(name);
  if (places?.includes(place)) return null;
  if (places) return { listAllowed: false, problem: `has "${name}", which only ${ownersOf(places, place)} takes.${HAS_NO_FRAME_AROUND_IT.has(place) || !places.includes("frame") ? "" : ` Put the ${place} in a frame that has it.`}` };
  const instead = WHAT_WORKS_INSTEAD.find(([names]) => names.test(name))?.[1];
  return { listAllowed: !instead, problem: `has "${name}", which isn't supported.${instead ? ` ${instead}` : meant(name, namesFor(place))}` };
}

const VALUE_HINTS: Partial<Record<DesignProperty, ReadonlyMap<string, string>>> = {
  alignItems: new Map([["baseline", " Words that share a line are one text with children."]]),
  overflow: new Map([["auto", " Nothing scrolls in a Design."], ["scroll", " Nothing scrolls in a Design."]]),
  display: new Map([["block", ' Things go under each other with flexDirection: "column".'], ["none", " Delete what isn't shown."]]),
};

const SHARES_OF_THE_PARENT = new Set<DesignProperty>(["left", "top", "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight", "padding"]);

export const isShareOfNothing = (property: DesignProperty, value: unknown, place: DesignPlace): boolean =>
  place === "screen" && SHARES_OF_THE_PARENT.has(property) && String(value).includes("%");

const orNames = (names: readonly string[]) => (names.length ? ` Close to it: ${quoted(names).join(", ")}.` : "");

function hintFor(name: string, value: unknown): string {
  if (typeof value !== "string" || !isProperty(name)) return "";
  if (name === "icon") return orNames(iconsLike(value));
  if (name === "fontFamily") return orNames(familiesLike(value));
  if (name === "backgroundImage" && value.includes("url(") && value.includes("gradient(")) return " For a gradient over an image, lay a frame with the gradient on it.";
  if (name === "background" && value.includes("url(")) return " An image goes in backgroundImage.";
  const kind: DesignValueKind = DESIGN_PROPERTIES[name];
  return typeof kind === "string" ? "" : VALUE_HINTS[name]?.get(value) ?? meant(value, kind);
}

export const MOST_VALUE_CHARS = 2000;
export const TOO_LONG_WITH_NAMED_VALUES = `is longer than ${MOST_VALUE_CHARS} characters with the named values it uses filled in.`;

export function charsWithNamedValues(variables: DesignVariables): (value: unknown) => number {
  const known = new Map<string, number>();
  const charsOf = (value: unknown): number => variablesIn(value).reduce((sum, name) => {
    const chars = known.get(name) ?? charsOf(variables[name]);
    known.set(name, chars);
    return sum + chars;
  }, String(value).length);
  return charsOf;
}

const HOLD_NO_NAMED_VALUE = new Set<DesignProperty>(["src", "icon", "d", "viewBox"]);

function namedValuesHint(property: DesignProperty, value: string, variables: DesignVariables): string {
  const used = variablesIn(value);
  if (HOLD_NO_NAMED_VALUE.has(property)) return " A named value can't stand for it.";
  if (!used.length) return " var() takes one name, such as var(--accent).";
  return ` ${used.map((name) => `${name} is ${shown(variables[name])}.`).join(" ")}${hintFor(property, withVariables(value, variables))}`;
}

function shown(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}...` : text;
}

export function changesOf(name: string, value: unknown, node: DesignStyle, place: DesignPlace, { images, variables }: Known): { changes: Changes } | { problem: string } {
  const shorthand = SHORTHANDS.get(name);
  const property = name as DesignProperty, kind: DesignValueKind = DESIGN_PROPERTIES[property];
  const takes = shorthand?.takes ?? (typeof kind === "string" ? DESIGN_VALUE_KINDS[kind] : list(quoted(kind), "or"));
  const refuse = (what: string, hint = "") => ({ problem: `has ${name}: ${shown(value)}. It takes ${what}.${hint}` });
  const missing = variablesIn(value).find((variable) => !Object.hasOwn(variables, variable));
  if (missing) return { problem: `has ${name}: ${shown(value)}, and there is no ${missing}.${meant(missing, Object.keys(variables)) || ` SetVariables({ ${JSON.stringify(missing)}: ... }) makes one.`}` };
  if (usesVariables(value) && charsWithNamedValues(variables)(value) > MOST_VALUE_CHARS) return { problem: `has ${name}: ${shown(value)}, which ${TOO_LONG_WITH_NAMED_VALUES}` };
  const stored = storedWith(variables);
  const next = shorthand || value === null ? undefined : stored(property, value);
  const changes = shorthand ? shorthand.changes(value, node, stored) : next === null ? null : { [property]: next };
  if (!changes) return refuse(takes, usesVariables(value) ? namedValuesHint(property, value, variables) : hintFor(name, value));
  if (value === null && NEEDED[place]?.includes(property)) return { problem: `needs its ${name}. Delete the node to remove it.` };
  const onScreen = place !== "screen" ? [] : Object.entries(changes).map(([changed, to]) => [changed, usesVariables(to) ? cssValue(changed as DesignProperty, withVariables(to, variables)) : to] as const);
  if (onScreen.some(([changed, to]) => (changed === "left" || changed === "top") && to === "auto")) return refuse("a number of pixels: its place on the Canvas");
  if (onScreen.some(([changed, to]) => isShareOfNothing(changed as DesignProperty, to, place))) return refuse("pixels on a Screen, which lies in nothing it could take a share of");
  const copied = withCopies(changes, images);
  return copied ? { changes: copied } : refuse(takes, " The server has no image with that name.");
}

const IN_A_GRID = new Set<DesignProperty>(["gridTemplateColumns", "gridTemplateRows", "gridAutoColumns", "gridAutoRows", "gridAutoFlow", "justifyItems"]);
const IN_LINES = new Set<DesignProperty>(["flexDirection", "flexWrap"]);
const PLACED = new Set<DesignProperty>(["left", "top", "right", "bottom"]);

export function idleProblem(property: DesignProperty, node: DesignStyle, place: DesignPlace): string | null {
  const isGrid = node.display === "grid";
  if (IN_A_GRID.has(property) && !isGrid) return 'needs display: "grid" for';
  if (IN_LINES.has(property) && isGrid) return 'has display: "grid", which has no use for';
  if (PLACED.has(property) && place !== "screen" && !node.position) return 'needs position: "absolute" for';
  return null;
}
