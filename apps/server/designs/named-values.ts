import type { Design, DesignVariables } from "../../../packages/shared/design/design.ts";
import { isProperty } from "../../../packages/shared/design/properties.ts";
import { variablesIn } from "../../../packages/shared/design/variables.ts";
import { changesOf, charsWithNamedValues, meant, MOST_VALUE_CHARS, TOO_LONG_WITH_NAMED_VALUES, type Known } from "./check.ts";
import { isRecord, short } from "./node-values.ts";
import { valuesOf } from "./parts.ts";
import { familyIn } from "./web-fonts.ts";

const NAME = /^--[\w-]+$/;

export interface NewVariables { variables: DesignVariables; changed: string[]; problems: string[] }

function loopIn(variables: DesignVariables): string[] | undefined {
  const path: string[] = [], onPath = new Set<string>(), ends = new Set<string>();
  function firstLoop(names: readonly string[]): string[] | undefined {
    for (const name of names) {
      if (onPath.has(name)) return [...path.slice(path.indexOf(name)), name];
      if (ends.has(name)) continue;
      path.push(name);
      onPath.add(name);
      const loop = firstLoop(variablesIn(variables[name]));
      if (loop) return loop;
      path.pop();
      onPath.delete(name);
      ends.add(name);
    }
    return undefined;
  }
  return firstLoop(Object.keys(variables));
}

export function variablesAfter(design: Design, given: unknown, images: Known["images"], labelOf: (id: string) => string): NewVariables {
  const before = design.variables ?? {}, variables = { ...before }, problems: string[] = [];
  if (!isRecord(given)) return { variables, changed: [], problems: [`the values are ${short(given)}. Give an object, such as { "--accent": "#e4572e", "--space": 12 }.`] };
  for (const [name, value] of Object.entries(given)) {
    if (!NAME.test(name)) problems.push(`${short(name)} can't be a name. One starts with two dashes, such as "--accent".`);
    else if (value === null) delete variables[name];
    else if (typeof value === "string") variables[name] = familyIn(value) ?? value.trim();
    else if (typeof value === "number") variables[name] = value;
    else problems.push(`${name} is ${short(value)}. It takes a number or a string.`);
  }
  const changed = [...new Set([...Object.keys(before), ...Object.keys(variables)])].filter((name) => before[name] !== variables[name]);

  for (const name of Object.keys(variables)) {
    const missing = variablesIn(variables[name]).find((inner) => !Object.hasOwn(variables, inner));
    if (missing) problems.push(`${name} is ${short(variables[name])}, and there is no ${missing}.${meant(missing, Object.keys(variables))}`);
  }
  const loop = loopIn(variables);
  if (loop) return { variables, changed, problems: [...problems, `${loop[0]} would be made from itself: ${loop.join(" uses ")}.`] };
  const charsOf = charsWithNamedValues(variables);
  for (const [name, value] of Object.entries(variables)) if (charsOf(value) > MOST_VALUE_CHARS) problems.push(`${name} ${TOO_LONG_WITH_NAMED_VALUES}`);
  if (problems.length) return { variables, changed, problems };

  const comesFrom = (name: string): boolean => changed.includes(name) || variablesIn(variables[name]).some(comesFrom);
  for (const node of Object.values(design.nodes)) for (const [name, value] of valuesOf(node)) {
    if (!isProperty(name) || !variablesIn(value).some(comesFrom)) continue;
    const checked = changesOf(name, value, node, design.screens.includes(node.id) ? "screen" : "frame", { images, variables });
    if ("problem" in checked) problems.push(`${labelOf(node.id)} ${checked.problem}`);
  }
  return { variables, changed, problems };
}
