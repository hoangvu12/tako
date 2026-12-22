import type { Design, DesignVariables } from "../../../packages/shared/design/design.ts";
import { isProperty } from "../../../packages/shared/design/properties.ts";
import { variablesIn } from "../../../packages/shared/design/variables.ts";
import { changesOf, meant, type Known } from "./check.ts";
import { isRecord, short } from "./node-values.ts";
import { valuesOf } from "./parts.ts";
import { firstKnownFamily } from "./web-fonts.ts";

const NAME = /^--[\w-]+$/;

export interface NewVariables { variables: DesignVariables; changed: string[]; problems: string[] }

function loopFrom(name: string, variables: DesignVariables, path: readonly string[] = []): string[] | undefined {
  if (path.includes(name)) return [...path.slice(path.indexOf(name)), name];
  for (const inner of variablesIn(variables[name])) {
    const loop = loopFrom(inner, variables, [...path, name]);
    if (loop) return loop;
  }
  return undefined;
}

/** The named values of a Design after a change, and what in the Design doesn't fit them. */
export function variablesAfter(design: Design, given: unknown, images: Known["images"], labelOf: (id: string) => string): NewVariables {
  const before = design.variables ?? {}, variables = { ...before }, problems: string[] = [];
  if (!isRecord(given)) return { variables, changed: [], problems: [`the values are ${short(given)}. Give an object, such as { "--accent": "#e4572e", "--space": 12 }.`] };
  for (const [name, value] of Object.entries(given)) {
    if (!NAME.test(name)) problems.push(`${short(name)} can't be a name. One starts with two dashes, such as "--accent".`);
    else if (value === null) delete variables[name];
    else if (typeof value === "string") variables[name] = firstKnownFamily(value) ?? value.trim();
    else if (typeof value === "number") variables[name] = value;
    else problems.push(`${name} is ${short(value)}. It takes a number or a string.`);
  }
  const changed = [...new Set([...Object.keys(before), ...Object.keys(variables)])].filter((name) => before[name] !== variables[name]);

  for (const name of Object.keys(variables)) {
    const missing = variablesIn(variables[name]).find((inner) => !Object.hasOwn(variables, inner)), loop = loopFrom(name, variables);
    if (missing) problems.push(`${name} is ${short(variables[name])}, and there is no ${missing}.${meant(missing, Object.keys(variables))}`);
    if (loop) problems.push(`${name} would be made from itself: ${loop.join(" uses ")}.`);
  }
  if (problems.length) return { variables, changed, problems };

  const comesFrom = (name: string): boolean => changed.includes(name) || variablesIn(variables[name]).some(comesFrom);
  for (const node of Object.values(design.nodes)) for (const [name, value] of valuesOf(node)) {
    if (!isProperty(name) || !variablesIn(value).some(comesFrom)) continue;
    const checked = changesOf(name, value, node, design.screens.includes(node.id) ? "screen" : "frame", { images, variables });
    if ("problem" in checked) problems.push(`${labelOf(node.id)} ${checked.problem}`);
  }
  return { variables, changed, problems };
}
