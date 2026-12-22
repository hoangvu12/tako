import type { DesignNodeType } from "../../../packages/shared/design/design.ts";
import { isProperty, type DesignPlace } from "../../../packages/shared/design/properties.ts";
import { changesOf, idleProblem, nameProblem, oneOf, type Known } from "./check.ts";
import { iconNamed } from "./icons.ts";

const SHOWN_CHARS = 60;
export const MAX_TEXT_CHARS = 10_000;

export interface Problems { found: string[]; places: Set<DesignPlace> }
export interface TextSoFar { chars: number }
export interface SetWhere { place: DesignPlace; label: string; words: TextSoFar }

export const isNothing = (value: unknown) => value === undefined || value === null;
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
export const short = (value: unknown) => {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}...` : text;
};
export const called = (type: DesignNodeType, name: unknown, text: unknown) => {
  const words = name ?? (type === "text" ? text : undefined);
  return words === undefined ? `${oneOf(type)} without a name` : `${type} ${short(words)}`;
};
export const tooLong = (chars: number) => `has a text of ${chars} characters. It takes at most ${MAX_TEXT_CHARS}: split it into several texts.`;

/** Sets the values on `node`, and returns what that changed, in the form a Design keeps. `undefined` is a property that isn't set any more. */
export function setValues(node: Record<string, unknown>, values: ReadonlyArray<[key: string, value: unknown]>, { place, label, words }: SetWhere, known: Known, problems: Problems): Record<string, unknown> {
  const changed: Record<string, unknown> = {};
  const problem = (what: string) => problems.found.push(`${label} ${what}`);
  const holdsWords = place === "text" || place === "innerText";
  function set(key: string, value: unknown): void {
    changed[key] = value;
    if (value === undefined) delete node[key];
    else node[key] = value;
  }
  for (const [key, value] of values) {
    if (key === "text" && !holdsWords) problem("has a text of its own. Put it in a text node among its children.");
    else if (key === "text" && node.children) problem("says what the texts in it say. Change those.");
    else if (key === "name" || key === "text") {
      if (value === null) set(key, undefined);
      else if (typeof value !== "string" && typeof value !== "number") problem(`has ${key}: ${short(value)}. It takes a string.`);
      else set(key, String(value));
      if (key !== "text") continue;
      words.chars += String(value).length;
      if (words.chars > MAX_TEXT_CHARS) problem(tooLong(words.chars));
    } else {
      const wrongName = nameProblem(key, place);
      const checked = wrongName ?? changesOf(key, value, node, place, known);
      if (wrongName?.listAllowed) problems.places.add(place);
      if ("problem" in checked) problem(checked.problem);
      else for (const [property, next] of Object.entries(checked.changes)) {
        set(property, next);
        if (property === "icon") set("outline", iconNamed(String(next))!.outline);
      }
    }
  }
  const idle = new Map<string, string[]>();
  for (const property of Object.keys(node).filter(isProperty)) {
    const why = idleProblem(property, node, place);
    if (why) idle.set(why, [...idle.get(why) ?? [], JSON.stringify(property)]);
  }
  for (const [why, properties] of idle) problem(`${why} ${properties.join(", ")}.`);
  return changed;
}
