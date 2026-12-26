import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const IMPORTED = /\b(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g;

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

const importsOf = once((file) => [...sourceOf(file).matchAll(IMPORTED)].flatMap(([, specifier]) => {
  const path = posix.join(posix.dirname(file), specifier!);
  return [path, `${path}.ts`, `${path}.tsx`, `${path}.mjs`, `${path}/index.ts`].find((name) => repoFiles.has(name) && existsSync(join(ROOT, name))) ?? [];
}));

export function filesReachedFrom(start: string, { stopAt = [] }: { stopAt?: readonly string[] } = {}): Set<string> {
  const reached = new Set([start]);
  for (const file of reached) if (!stopAt.includes(file)) for (const imported of importsOf(file)) reached.add(imported);
  return reached;
}
