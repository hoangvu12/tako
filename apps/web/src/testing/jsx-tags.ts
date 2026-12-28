import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

interface JsxTag { at: string; file: string; name: string; text: string }

export function jsxTags(file: string, source: string, names: readonly string[]): JsxTag[] {
  if (names.length === 0) return [];
  let line = 1;
  let counted = 0;
  return [...source.matchAll(new RegExp(`<(${names.join("|")})(?![\\w.])`, "g"))].map((match) => {
    for (; counted < match.index; counted++) if (source[counted] === "\n") line++;
    let depth = 0;
    let end = match.index;
    for (; end < source.length; end++) {
      if (source[end] === "{") depth++;
      else if (source[end] === "}") depth--;
      else if (source[end] === ">" && depth === 0) break;
    }
    return { at: `${file}:${line}`, file, name: match[1]!, text: source.slice(match.index, end) };
  });
}

export const pageFiles = () => readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
  .map((file) => ({ file, source: readFileSync(join(SRC, file), "utf8") }));

export function classesGiven(tag: string): string[] {
  const start = tag.search(/\bclassName=/);
  if (start === -1) return [];
  const open = start + "className=".length;
  let end = tag[open] === '"' ? tag.indexOf('"', open + 1) : open;
  if (tag[open] !== '"') {
    for (let depth = 0; end < tag.length; end++) {
      if (tag[end] === "{") depth++;
      else if (tag[end] === "}" && --depth === 0) break;
    }
  }
  return [...tag.slice(open, end + 1).matchAll(/"([^"]*)"/g)].flatMap((literal) => literal[1]!.split(/\s+/)).filter(Boolean);
}
