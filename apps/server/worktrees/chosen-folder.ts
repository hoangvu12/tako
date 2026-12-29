import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve } from "node:path";

import { validateBotCwd } from "../bot-cwd.ts";
import { gitAgrees } from "./git.ts";

export async function worktreeFolder(typed: string): Promise<{ folder: string } | { error: string }> {
  const path = typed === "~" || /^~[\\/]/.test(typed) ? homedir() + typed.slice(1) : typed;
  if (!isAbsolute(path)) return { error: "Give the folder's full path." };
  const folder = resolve(path);
  let there = folder;
  while (!existsSync(there) && dirname(there) !== there) there = dirname(there);
  if (await gitAgrees(there, ["rev-parse", "--git-dir"]).catch(() => false)) return { error: "That folder is inside a project. Choose one outside it." };
  try {
    await mkdir(folder, { recursive: true });
  } catch (error) {
    return { error: `That folder can't be used: ${(error as Error).message}` };
  }
  const checked = validateBotCwd(folder);
  return checked.ok ? { folder } : { error: checked.error };
}
