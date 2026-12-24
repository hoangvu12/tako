import { existsSync, lstatSync, mkdirSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";

import { linkTarget } from "../app-skills/links.ts";

/** Claude Code (2.1.358) loads these from the `.claude` of a folder given with --add-dir. */
const LOADED_FROM_ADDED_FOLDER = ["skills", "commands", "agents"];

export function claudeOwnSetupFolder(personDir: string, dataDir: string): string {
  const folder = join(dataDir, "claude-own-setup"), claude = join(folder, ".claude");
  mkdirSync(claude, { recursive: true, mode: 0o700 });
  for (const part of LOADED_FROM_ADDED_FOLDER) {
    const theirs = join(personDir, part), link = join(claude, part), wanted = existsSync(theirs);
    if (wanted && linkTarget(link) === theirs) continue;
    if (lstatSync(link, { throwIfNoEntry: false })) unlinkSync(link);
    if (wanted) symlinkSync(theirs, link, process.platform === "win32" ? "junction" : "dir");
  }
  return folder;
}
