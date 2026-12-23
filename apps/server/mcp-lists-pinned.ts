import { existsSync } from "node:fs";
import { join } from "node:path";

import { CLAUDE_CODE_MCP_PREFIX } from "../../packages/shared/app-settings.ts";
import { writeFileAtomic } from "./atomic.ts";
import { mcpServerServes, parseStoredMcpServer } from "./mcp-registry.ts";
import type { OwnMcpServers } from "./own-mcp-servers.ts";

type ListedBot = { id: string; mcpServers?: string[] };
type Pinned = { botId: string; mcpServers: string[] };

const PINNED_FILE = "mcp-lists-pinned.json";

export function mcpListsToPin(bots: readonly ListedBot[], servers: Readonly<Record<string, unknown>> | undefined): Pinned[] {
  return bots.filter((bot) => !bot.mcpServers).map((bot) => ({
    botId: bot.id,
    mcpServers: Object.entries(servers ?? {}).flatMap(([name, raw]) => {
      const parsed = parseStoredMcpServer(name, raw);
      return parsed.ok && mcpServerServes(parsed.server, bot.id) ? [name] : [];
    }),
  }));
}

/** Lists written before every bot had the person's Claude Code servers name the ones it may use, as `claude-code:<name>`:
 * those stay on for that bot and its other Claude Code servers are off. */
export function claudeCodeListsConverted(bots: readonly ListedBot[], own: OwnMcpServers): Array<Pinned & { mcpServersOff: string[] }> {
  return bots.flatMap((bot) => {
    const kept = bot.mcpServers?.filter((name) => name.startsWith(CLAUDE_CODE_MCP_PREFIX)) ?? [];
    if (!kept.length) return [];
    const off = own.entries.filter((entry) => entry.source === "claudeCode" && Object.hasOwn(own.servers, entry.name) && !kept.includes(`${CLAUDE_CODE_MCP_PREFIX}${entry.theirName}`));
    return [{ botId: bot.id, mcpServers: bot.mcpServers!.filter((name) => !kept.includes(name)), mcpServersOff: off.map((entry) => entry.name) }];
  });
}

export function pinMcpListsOnce(dataDir: string, pinned: () => Pinned[], patch: (botId: string, mcpServers: string[]) => void): void {
  const file = join(dataDir, PINNED_FILE);
  if (existsSync(file)) return;
  for (const { botId, mcpServers } of pinned()) patch(botId, mcpServers);
  writeFileAtomic(file, JSON.stringify({ pinnedAt: Date.now() }), { mode: 0o600 });
}
