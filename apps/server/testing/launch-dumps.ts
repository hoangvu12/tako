import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { agentsEnv } from "./mounted-mcp.ts";

export type LaunchDump = { pid: number; prompt: unknown; systemPrompt?: string; mcpConfig: { mcpServers: Record<string, any> } | null; askSocket: string | null };

/** Every launch dump in the folder that reads whole (one still being written is skipped; the next poll sees it). */
export function launchDumps(dir: string): LaunchDump[] {
  let names: string[];
  try { names = readdirSync(dir).filter((name) => /^dump-\d+\.json$/.test(name)); } catch { return []; }
  const dumps: LaunchDump[] = [];
  for (const name of names) {
    try { dumps.push(JSON.parse(readFileSync(join(dir, name), "utf8")) as LaunchDump); } catch { /* being written */ }
  }
  return dumps;
}

export function launchDumpHolding(dir: string, needle: string): LaunchDump | null {
  return launchDumps(dir).find((dump) => JSON.stringify([dump, agentsEnv(dump.mcpConfig?.mcpServers.agents)]).includes(needle)) ?? null;
}
