import { readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

/** agent-desktop keeps what it read from windows in the person's own folder, beside sessions that aren't ours. With a folder
 * of its own (AGENT_DESKTOP_HOME) 1.4.1 never draws the bot's cursor on Windows. */
export function keptSessions(name: string, folder = join(homedir(), ".agent-desktop", "sessions")) {
  const manifest = z.object({ name: z.literal(name) });
  const isOurs = (id: string) => {
    try { return manifest.safeParse(JSON.parse(readFileSync(join(folder, id, "session.json"), "utf8"))).success; } catch { return false; }
  };
  const all = () => { try { return readdirSync(folder); } catch { return []; } };
  const forget = (id: string) => {
    try { rmSync(join(folder, id), { recursive: true, force: true }); } catch (error) { console.warn(`[device-control] agent-desktop session ${id} stays until the next start: ${String(error)}`); }
  };
  return { name, forget, forgetAll: () => { for (const id of all()) if (isOurs(id)) forget(id); } };
}
