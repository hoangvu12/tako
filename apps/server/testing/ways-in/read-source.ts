import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export interface Source { file: string; text: string }

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const CODE = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs"]);
const NOT_SHIPPED = new Set(["node_modules", "testing", "stand-in", "vendor", "fixtures", "dist"]);

export function sourcesUnder(folder: string): Source[] {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return NOT_SHIPPED.has(entry.name) ? [] : files(path);
    return CODE.has(extname(entry.name)) && !/\.(?:node-)?test\.|\.d\.[mc]?ts$/.test(entry.name) ? [path] : [];
  });
  return files(join(ROOT, folder)).map((path) => ({ file: relative(ROOT, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));
}

export const sourceOf = (file: string): Source => ({ file, text: readFileSync(join(ROOT, file), "utf8") });

const parsed = new WeakMap<Source, ts.SourceFile>();

function parse(source: Source): ts.SourceFile {
  const known = parsed.get(source);
  if (known) return known;
  const { file, text } = source;
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : /\.[mc]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const made = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  parsed.set(source, made);
  return made;
}

export function eachNode(given: Source, visit: (node: ts.Node, source: ts.SourceFile) => void): void {
  const source = parse(given);
  const walk = (node: ts.Node) => { visit(node, source); ts.forEachChild(node, walk); };
  walk(source);
}

export const unique = (ways: Iterable<string>): string[] => [...new Set(ways)].sort();
