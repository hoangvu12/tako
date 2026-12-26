import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

const programHome = ({ AGENT_DESKTOP_HOME, HOME }: NodeJS.ProcessEnv) => AGENT_DESKTOP_HOME ?? join(HOME ?? homedir(), ".agent-desktop");

const keptElement = z.object({
  pid: z.number(), source_window_id: z.string().optional(),
  bounds: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).optional(),
});
export type KeptElement = z.infer<typeof keptElement>;

export function keptSessions(name: string, folder = join(programHome(process.env), "sessions")) {
  const manifest = z.object({ name: z.literal(name) });
  const isOurs = (id: string) => {
    try { return manifest.safeParse(JSON.parse(readFileSync(join(folder, id, "session.json"), "utf8"))).success; } catch { return false; }
  };
  const refs = z.object({ inner: z.record(z.string(), keptElement) });
  const elementOf = (id: string, ref: string) => {
    const [, snapshot, element] = /^@([\w-]+):(e\d+)$/.exec(ref) ?? [];
    const file = snapshot && join(folder, id, "snapshots", snapshot, "refmap.json");
    return file && existsSync(file) ? refs.parse(JSON.parse(readFileSync(file, "utf8"))).inner[`@${element}`] ?? null : null;
  };
  const all = () => { try { return readdirSync(folder); } catch { return []; } };
  const forget = (id: string) => {
    try { rmSync(join(folder, id), { recursive: true, force: true }); } catch (error) { console.warn(`[device-control] agent-desktop session ${id} stays until the next start: ${String(error)}`); }
  };
  return { name, elementOf, forget, forgetAll: () => { for (const id of all()) if (isOurs(id)) forget(id); } };
}
