import type { DesignNodeType, DesignStyle } from "../../../packages/shared/design/design.ts";
import { DESIGN_PROPERTIES, DESIGN_PROPERTY_PLACES, DESIGN_VALUE_KINDS, type DesignPlace, type DesignProperty, type DesignValueKind } from "../../../packages/shared/design/properties.ts";
import { closeNames } from "../close-names.ts";
import { SHORTHANDS, type Changes } from "./shorthands.ts";
import { stored } from "./values.ts";

const A_NODE: Record<DesignPlace, string> = { screen: "A Screen", frame: "A frame", text: "A text", innerText: "A text inside a text" };
const PROPERTIES = Object.keys(DESIGN_PROPERTIES) as DesignProperty[];

export function placeOf(type: DesignNodeType, parentType: DesignNodeType | null): DesignPlace {
  if (type === "text") return parentType === "text" ? "innerText" : "text";
  return parentType ? "frame" : "screen";
}

export const fits = (property: DesignProperty, place: DesignPlace): boolean => DESIGN_PROPERTY_PLACES[property].includes(place);

export const isProperty = (name: string): name is DesignProperty => Object.hasOwn(DESIGN_PROPERTIES, name);

const placesOf = (name: string): readonly DesignPlace[] | null => {
  const property = isProperty(name) ? name : SHORTHANDS.get(name)?.storedAs[0];
  return property ? DESIGN_PROPERTY_PLACES[property] : null;
};
const namesFor = (place: DesignPlace): string[] => [...PROPERTIES, ...SHORTHANDS.keys()].filter((name) => placesOf(name)!.includes(place));

export function allowedFor(place: DesignPlace): string {
  return `${A_NODE[place]} takes ${PROPERTIES.filter((property) => fits(property, place)).join(", ")}.`;
}

const list = (words: readonly string[], join: string) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${join} ${words.at(-1)}`);
const quoted = (words: readonly string[]) => words.map((word) => JSON.stringify(word));

function meant(wanted: string, names: readonly string[]): string {
  const [closest] = wanted.length > 2 ? closeNames(wanted, names, 1) : [];
  return closest ? ` Did you mean ${JSON.stringify(closest)}?` : "";
}

function ownersOf(places: readonly DesignPlace[], asked: DesignPlace): string {
  if (asked === "innerText" && places.includes("text")) return "the text around it";
  const frames = places.includes("frame") ? [places.includes("screen") ? "a frame" : "a frame inside a Screen"] : places.includes("screen") ? ["a Screen"] : [];
  return list([...frames, ...(places.includes("text") ? ["a text"] : [])], "or");
}

const WHAT_WORKS_INSTEAD: ReadonlyArray<[names: RegExp, instead: string]> = [
  [/^style$/, "There is no style object: each property goes on the node itself."],
  [/^id$/, "The server gives each node its id: keep what Insert returns."],
  [/^(animation|transition|willChange)/, "Nothing moves in a Design: draw the moment to show."],
  [/^@/, "A Design has no media queries: draw a Screen for each size."],
  [/^&?:/, "A Design has no pseudo-classes: draw that state, or that part, as a node of its own."],
  [/^(cursor|pointerEvents|userSelect|scroll.*|resize)$/, "A Design is only looked at: leave it out."],
  [/^border(Color|Width|Style)$/, 'Write the whole border, such as border: "1px solid #e5e7eb".'],
  [/^outline/, 'Use border, or boxShadow: "0 0 0 2px #2563eb" for a line around it.'],
  [/^(textOverflow|WebkitLineClamp|WebkitBoxOrient|wordBreak|overflowWrap)$/, "A text breaks between words by itself; lineClamp ends it with … after that many lines."],
  [/^(overflowX|overflowY)$/, 'Use overflow: "hidden".'],
  [/^(objectFit|objectPosition)$/, "It is for images."],
  [/^(backgroundClip|WebkitBackgroundClip|WebkitTextFillColor)$/, "Letters have one colour: use color."],
  [/^float$/, 'Use a frame with flexDirection: "row".'],
  [/^visibility$/, "Delete what isn't shown, or use opacity."],
  [/^boxSizing$/, "Leave it out: a size always includes padding and border."],
];

export function nameProblem(name: string, place: DesignPlace): { problem: string; listAllowed: boolean } | null {
  const places = placesOf(name);
  if (places?.includes(place)) return null;
  if (places) return { listAllowed: false, problem: `has "${name}", which only ${ownersOf(places, place)} takes.${place === "text" ? " Put the text in a frame that has it." : ""}` };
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

export function changesOf(name: string, value: unknown, node: DesignStyle, place: DesignPlace): { changes: Changes } | { problem: string } {
  const shorthand = SHORTHANDS.get(name);
  const property = name as DesignProperty;
  const refuse = (takes: string, hint = "") => ({ problem: `has ${name}: ${JSON.stringify(value) ?? String(value)}. It takes ${takes}.${hint}` });
  const taken = (changes: Changes) => {
    const share = Object.entries(changes).some(([name, next]) => isShareOfNothing(name as DesignProperty, next, place));
    return share ? refuse("pixels on a Screen, which lies in nothing it could take a share of") : { changes };
  };
  if (shorthand) {
    const changes = shorthand.changes(value, node);
    return changes ? taken(changes) : refuse(shorthand.takes);
  }
  if (value === null) return { changes: { [property]: undefined } };
  const next = stored(property, value), kind: DesignValueKind = DESIGN_PROPERTIES[property];
  if (place === "screen" && (property === "left" || property === "top") && next === "auto") return refuse("a number of pixels: its place on the Canvas");
  if (next !== null) return taken({ [property]: next });
  if (typeof kind === "string") return refuse(DESIGN_VALUE_KINDS[kind]);
  return refuse(list(quoted(kind), "or"), typeof value === "string" ? VALUE_HINTS[property]?.get(value) ?? meant(value, kind) : "");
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
