import { homedir } from "node:os";
import { join } from "node:path";
import { mcpCallTimeoutMinutes, type AppConfig } from "./config.ts";
import { correctiveRounds } from "./host/loop-guard.ts";

export function settingsTurnFields(cfg: AppConfig, home = homedir()): {
  claudeUserSetupDir: string;
  mcpCallTimeoutMs: number;
  toolErrorCorrectiveRounds?: number;
} {
  const rounds = correctiveRounds(cfg);
  return {
    claudeUserSetupDir: join(home, ".claude"),
    mcpCallTimeoutMs: mcpCallTimeoutMinutes(cfg) * 60_000,
    ...(rounds === undefined ? {} : { toolErrorCorrectiveRounds: rounds }),
  };
}
