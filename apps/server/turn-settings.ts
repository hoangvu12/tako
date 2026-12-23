import { homedir } from "node:os";
import { join } from "node:path";
import type { AppSettings } from "../../packages/shared/app-settings.ts";
import { claudeCodeMcpFor } from "./claude-code-mcp.ts";
import { mcpCallTimeoutMinutes, type AppConfig } from "./config.ts";
import { correctiveRounds } from "./host/loop-guard.ts";

/** The fields of an engine turn that come from Settings. */
export function settingsTurnFields(cfg: AppConfig, shared: AppSettings, botMcpServers: readonly string[] | undefined, home = homedir()): {
  claudeCodeMcp?: Record<string, Record<string, unknown>>;
  claudeUserSetupDir?: string;
  mcpCallTimeoutMs: number;
  toolErrorCorrectiveRounds?: number;
} {
  const rounds = correctiveRounds(cfg);
  const claudeCodeMcp = shared.claudeUserMcp ? claudeCodeMcpFor(botMcpServers, home) : {};
  return {
    ...(Object.keys(claudeCodeMcp).length ? { claudeCodeMcp } : {}),
    ...(shared.claudeUserSetup ? { claudeUserSetupDir: join(home, ".claude") } : {}),
    mcpCallTimeoutMs: mcpCallTimeoutMinutes(cfg) * 60_000,
    ...(rounds === undefined ? {} : { toolErrorCorrectiveRounds: rounds }),
  };
}
