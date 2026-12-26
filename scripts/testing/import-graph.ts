import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const IMPORTED = /\bimport\s*\(\s*["']([^"']+)["']|\b(?:import|export)\s+(?!type\b)(?:[\w*\s{},$]+\sfrom\s*)?["']([^"']+)["']/g;
const PAGE = "@/";

const repoFiles = new Set(execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 })
  .split("\n").filter((file) => /\.(?:ts|tsx|mjs|js)$/.test(file)));

function once<T>(work: (file: string) => T): (file: string) => T {
  const known = new Map<string, T>();
  return (file) => {
    if (!known.has(file)) known.set(file, work(file));
    return known.get(file)!;
  };
}

export const sourceOf = once((file) => readFileSync(join(ROOT, file), "utf8"));

export const endToEndTests = () => [...repoFiles].filter((file) => file.endsWith(".e2e.test.ts") && existsSync(join(ROOT, file))).sort();

const possibleImportsOf = once((file) => [...sourceOf(file).matchAll(IMPORTED)].flatMap(([, dynamic, fixed]) => {
  const specifier = dynamic ?? fixed!;
  if (!specifier.startsWith(".") && !specifier.startsWith(PAGE)) return [];
  const path = specifier.startsWith(PAGE) ? `apps/web/src/${specifier.slice(PAGE.length)}` : posix.join(posix.dirname(file), specifier);
  return [[path, `${path}.ts`, `${path}.tsx`, `${path}.mjs`, `${path}/index.ts`]];
}));

const importsOf = once((file) => possibleImportsOf(file).flatMap((names) => names.find((name) => repoFiles.has(name) && existsSync(join(ROOT, name))) ?? []));

export function filesReachedFrom(start: string, { stopAt = [] }: { stopAt?: readonly string[] } = {}): Set<string> {
  const reached = new Set([start]);
  for (const file of reached) if (!stopAt.includes(file)) for (const imported of importsOf(file)) reached.add(imported);
  return reached;
}

/** Every file that imports one of `changed`, directly or through others, with how many imports lie between; a deleted file counts for those that still import it. */
export function stepsFrom(changed: readonly string[]): Map<string, number> {
  const importers = new Map<string, string[]>();
  for (const file of repoFiles) {
    if (!existsSync(join(ROOT, file))) continue;
    for (const name of possibleImportsOf(file).flat()) importers.set(name, [...importers.get(name) ?? [], file]);
  }
  const steps = new Map(changed.map((file) => [file, 0]));
  for (const [file, away] of steps) for (const importer of importers.get(file) ?? []) if (!steps.has(importer)) steps.set(importer, away + 1);
  return steps;
}
