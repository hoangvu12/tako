// A script's output kept in the bot's own folder (RoutineProbe.saveTo). Security: the file must resolve inside the folder, and a link at its name is never followed.
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, sep } from "node:path";

import { writeFileAtomic } from "./atomic.ts";
import { localIso } from "./local-time.ts";
import { workspaceRelative } from "./routine-quiet.ts";

/** An appended file keeps its newest bytes up to this. */
export const SAVED_MAX_BYTES = 1024 * 1024;
const isInsideCharacter = (byte: number) => (byte & 0xc0) === 0x80;
const OUTSIDE = "its folder leads outside the bot's own folder";

/** Writes the output, replacing the file or added to its end; null once written (or with nothing to write), else why not. */
export function saveScriptOutput(workspace: string, relative: string, output: string, mode?: "append", now = Date.now()): string | null {
  const text = output.trim();
  if (!text) return null;
  try {
    const path = workspaceRelative(relative);
    mkdirSync(workspace, { recursive: true, mode: 0o700 });
    const root = realpathSync(workspace);
    const target = join(root, path);
    let existing = dirname(target);
    while (!existsSync(existing)) existing = dirname(existing);
    const leadsOutside = (reached: string) => reached !== root && !reached.startsWith(root + sep);
    if (leadsOutside(realpathSync(existing))) return OUTSIDE;
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    const folder = realpathSync(dirname(target));
    if (leadsOutside(folder)) return OUTSIDE;
    let before = "";
    try {
      const stat = lstatSync(target);
      if (!stat.isFile()) return "something other than a plain file has that name";
      if (mode === "append") before = readFileSync(target, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const next = mode === "append" ? `${before}${before && !before.endsWith("\n") ? "\n" : ""}## ${localIso(now)}\n${text}\n` : `${text}\n`;
    const bytes = Buffer.from(next, "utf8");
    let start = Math.max(0, bytes.length - SAVED_MAX_BYTES);
    while (isInsideCharacter(bytes[start]!)) start += 1;
    writeFileAtomic(join(folder, path.split("/").at(-1)!), bytes.subarray(start), { mode: 0o600 });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
