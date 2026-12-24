import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { DATA_DIR } from "../config.ts";

/** Grok (1.0.41 to 1.0.116) takes skills beside the turn's folder only from a plugin folder, and skips linked ones there. */
export const takesPluginCopies = (driverKind: string): boolean => driverKind === "grokAgent";

const pluginFolder = (threadId: string) => join(DATA_DIR, "skill-plugins", threadId);

/** Grok ignores a plugin that has neither a manifest nor a skill when its session opens, even once it gets one. */
export function skillPlugin(threadId: string): string {
  const folder = pluginFolder(threadId);
  mkdirSync(join(folder, "skills"), { recursive: true, mode: 0o700 });
  writeFileSync(join(folder, "plugin.json"), JSON.stringify({ name: "tako", version: "1.0.0", description: "Skills" }));
  return folder;
}

export async function copySkills(threadId: string, folders: readonly string[]): Promise<void> {
  const plugin = skillPlugin(threadId), copied = join(plugin, "copied.json"), wanted = JSON.stringify(folders);
  if (await readFile(copied, "utf8").catch(() => null) === wanted) return;
  await rm(copied, { force: true });
  await rm(join(plugin, "skills"), { recursive: true, force: true });
  await Promise.all(folders.map((folder) => cp(folder, join(plugin, "skills", basename(folder)), { recursive: true })));
  await writeFile(copied, wanted);
}

export const removeSkillPlugin = (threadId: string): void => rmSync(pluginFolder(threadId), { recursive: true, force: true });
