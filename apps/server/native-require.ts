import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

/** Null means the server's own node_modules. */
export function nativeModulesDirectory(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.TAKO_DUCKDB_DIR) return env.TAKO_DUCKDB_DIR;
  if (env.TAKO_RESOURCES_PATH) {
    const staged = join(env.TAKO_RESOURCES_PATH, "duckdb");
    if (existsSync(staged)) return staged;
  }
  return null;
}

/** createRequire resolves upwards from the anchor, so one inside <dir>/node_modules finds the staged packages first. */
export function nativeRequire(directory: string | null = nativeModulesDirectory()): NodeJS.Require {
  return createRequire(directory ? join(directory, "node_modules", "tako-native-anchor.js") : import.meta.url);
}
