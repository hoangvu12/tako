import type { AppConfig } from "./config.ts";

export function anthropicKeyEnv(anthropic: AppConfig["anthropic"], claudeApiInstance: boolean): Record<string, string> {
  if (!anthropic?.key || (!claudeApiInstance && anthropic.everyClaudeBot === false)) return {};
  return { ANTHROPIC_API_KEY: anthropic.key, ...(anthropic.url ? { ANTHROPIC_BASE_URL: anthropic.url } : {}) };
}
