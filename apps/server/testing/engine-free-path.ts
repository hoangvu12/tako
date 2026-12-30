// A fixture server's PATH never reaches this machine's engine CLIs: the engine guard ends a fixture that launches one.
// node often shares its folder with them (~/.local/bin, /opt/homebrew/bin), so it can get a folder of its own.
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { REAL_ENGINES } from "../engine-guard.ts";

const holdsEngine = (folder: string): boolean =>
  [...REAL_ENGINES].some((name) => ["", ".exe", ".cmd"].some((ext) => existsSync(join(folder, name + ext))));

export function pathWithoutEngines(path: string | undefined): string {
  return (path ?? "").split(delimiter).filter((folder) => folder && !holdsEngine(folder)).join(delimiter);
}

/** a folder with this node and no engine CLI: node's own folder, or one under `scratch` that starts it */
export function nodeOnlyFolder(scratch: string): string {
  const own = dirname(process.execPath);
  const isWindows = process.platform === "win32";
  const compileCache = isWindows ? undefined : process.env.NODE_COMPILE_CACHE;
  if (!compileCache && !holdsEngine(own)) return own;
  const folder = join(scratch, "node-bin");
  const node = join(folder, isWindows ? "node.exe" : "node");
  mkdirSync(folder, { recursive: true });
  if (existsSync(node)) return folder;
  if (compileCache) writeFileSync(node, `#!/bin/sh\nNODE_COMPILE_CACHE='${compileCache}' exec '${process.execPath}' "$@"\n`, { mode: 0o755 });
  else symlinkSync(process.execPath, node);
  return folder;
}

export function engineFreePath(scratch: string, path?: string): string {
  return [nodeOnlyFolder(scratch), pathWithoutEngines(path)].filter(Boolean).join(delimiter);
}
