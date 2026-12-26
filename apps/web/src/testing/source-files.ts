import { readdirSync } from "node:fs";
import { join } from "node:path";

const productCode = (name: string) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name);

export function sourceFiles(dir: string, keep = productCode): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path, keep);
    return keep(entry.name) ? [path] : [];
  });
}
