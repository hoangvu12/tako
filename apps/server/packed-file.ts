import { existsSync, readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";

export function dataFileText(path: string): string {
  const packed = `${path}.br`;
  return (existsSync(packed) ? brotliDecompressSync(readFileSync(packed)) : readFileSync(path)).toString("utf8");
}
