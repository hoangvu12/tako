import { statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";

import { isOwnThreadFolder } from "../../packages/shared/thread-folder.ts";
import { DATA_DIR } from "./config.ts";
import { worktreesDir } from "./worktrees/make.ts";
import { foreignDataDir, pickedFolderLost } from "./own-folders.ts";
import { isInside } from "./projects/folder.ts";

const SYSTEM_FOLDERS = new Set([
  "/", "/System", "/Library", "/Applications", "/Users", "/Volumes", "/usr", "/bin", "/sbin", "/etc", "/var", "/opt", "/private",
  "/private/etc", "/private/var", "/dev", "/proc", "/sys", "/boot", "/home", "/root", "/lib", "/lib64", "/snap", "/srv", "/mnt", "/media",
].map((path) => path.toLowerCase()));

export function isSystemFolder(path: string): boolean {
  const unix = path.replace(/\\/g, "/").replace(/\/+$/, "") || "/";
  if (/^[a-z]:$/i.test(unix)) return true;
  if (/^[a-z]:\/(windows|program files|program files \(x86\)|programdata|users)$/i.test(unix)) return true;
  return SYSTEM_FOLDERS.has(unix.toLowerCase());
}

export type CwdValidation ={ ok: true; cwd: string | null } | { ok: false; error: string };

export function validateBotCwd(input: unknown): CwdValidation {
  if (input === null) return { ok: true, cwd: null };
  if (typeof input !== "string") return { ok: false, error: "working folder must be a path" };
  const trimmed = input.trim();
  if (!trimmed) return { ok: true, cwd: null };
  const expanded = trimmed === "~" || trimmed.startsWith("~/") ? homedir() + trimmed.slice(1) : trimmed;
  if (!isAbsolute(expanded)) return { ok: false, error: "working folder must be an absolute path" };
  const cwd = resolve(expanded);
  let stat;
  try {
    stat = statSync(cwd);
  } catch {
    return { ok: false, error: `that folder doesn't exist: ${cwd}` };
  }
  if (!stat.isDirectory()) return { ok: false, error: `that path is not a folder: ${cwd}` };
  if (isSystemFolder(cwd)) return { ok: false, error: "Pick a project folder, not a whole disk or system folder: a bot working there could change files your computer needs." };
  if (foreignDataDir(cwd, DATA_DIR)) return { ok: false, error: "that folder belongs to another Tako workspace" };
  return { ok: true, cwd };
}

export function folderToFollow(bot: { id: string; cwd?: string }, threadId: string, threadCwd: string | null | undefined,
  opts: { worksInFolders: boolean; keepsPrivateFolder: boolean; dataDir: string }): string | undefined {
  if (!bot.cwd || !opts.worksInFolders || opts.keepsPrivateFolder) return undefined;
  return isOwnThreadFolder(threadCwd, bot.id, threadId) && !pickedFolderLost(bot.cwd, opts.dataDir) ? bot.cwd : undefined;
}

export function sharedProjectFolder(cwd: string | null | undefined, dataDir: string): string | undefined {
  const checked = cwd ? validateBotCwd(cwd) : undefined;
  if (!checked?.ok || !checked.cwd) return undefined;
  return isInside(checked.cwd, resolve(dataDir)) && !isInside(checked.cwd, resolve(worktreesDir(dataDir))) ? undefined : checked.cwd;
}
