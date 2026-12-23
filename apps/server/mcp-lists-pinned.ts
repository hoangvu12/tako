import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { readSavedStateOrEmpty, writeFileAtomic } from "./atomic.ts";
import { mcpServerServes, parseStoredMcpServer } from "./mcp-registry.ts";
import type { OwnMcpServers } from "./own-mcp-servers.ts";

type ListedBot = { id: string; mcpServers?: string[] };
type Pinned = { botId: string; mcpServers: string[] };

const PINNED_FILE = "mcp-lists-pinned.json";
const OLD_SWITCHES_FILE = "app-settings.json";
const CLAUDE_CODE_MCP_PREFIX = "claude-code:";

export function mcpListsToPin(bots: readonly ListedBot[], servers: Readonly<Record<string, unknown>> | undefined): Pinned[] {
  return bots.filter((bot) => !bot.mcpServers).map((bot) => ({
    botId: bot.id,
    mcpServers: Object.entries(servers ?? {}).flatMap(([name, raw]) => {
      const parsed = parseStoredMcpServer(name, raw);
      return parsed.ok && mcpServerServes(parsed.server, bot.id) ? [name] : [];
    }),
  }));
}

export function claudeCodeListsConverted<Bot extends ListedBot>(bots: readonly Bot[], own: OwnMcpServers, listCoveredClaudeCode: (bot: Bot) => boolean): Array<Pinned & { mcpServersOff: string[] }> {
  return bots.flatMap((bot) => {
    if (!bot.mcpServers) return [];
    const kept = bot.mcpServers.filter((name) => name.startsWith(CLAUDE_CODE_MCP_PREFIX));
    if (!kept.length && !listCoveredClaudeCode(bot)) return [];
    const off = own.entries.filter((entry) => entry.source === "claudeCode" && Object.hasOwn(own.servers, entry.name) && !kept.includes(`${CLAUDE_CODE_MCP_PREFIX}${entry.theirName}`));
    return [{ botId: bot.id, mcpServers: bot.mcpServers.filter((name) => !kept.includes(name)), mcpServersOff: off.map((entry) => entry.name) }];
  });
}

export function retireClaudeCodeSwitch(dataDir: string, convert: (wasOn: boolean) => void): void {
  const file = join(dataDir, OLD_SWITCHES_FILE);
  const { claudeUserMcp, ...others } = readSavedStateOrEmpty(file, z.record(z.string(), z.unknown()), {});
  convert(claudeUserMcp === true);
  if (claudeUserMcp !== undefined) writeFileAtomic(file, `${JSON.stringify(others, null, 2)}\n`);
}

export function pinMcpListsOnce(dataDir: string, pinned: () => Pinned[], patch: (botId: string, mcpServers: string[]) => void): void {
  const file = join(dataDir, PINNED_FILE);
  if (existsSync(file)) return;
  for (const { botId, mcpServers } of pinned()) patch(botId, mcpServers);
  writeFileAtomic(file, JSON.stringify({ pinnedAt: Date.now() }), { mode: 0o600 });
}
