import type { DesignVariables } from "./design.ts";

const USE = /var\(\s*(--[\w-]+)\s*\)/g;

export const usesVariables = (value: unknown): value is string => typeof value === "string" && value.includes("var(");

export const variablesIn = (value: unknown): string[] => (usesVariables(value) ? [...value.matchAll(USE)].map(([, name]) => name!) : []);

/** The value with every `var()` filled in, also those in the named values themselves. */
export const withVariables = (value: string, variables: DesignVariables): string =>
  value.replace(USE, (_, name: string) => withVariables(String(variables[name] ?? ""), variables));
