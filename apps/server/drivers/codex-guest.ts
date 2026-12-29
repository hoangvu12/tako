import { plainRecord } from "./codex-app-approval.ts";
import { TOOL_FEATURES_OFF } from "./codex-background-text.ts";

/** A guest-driven turn's app-server: shell, unified exec and image reads (codex-cli 0.159.0
 * `features`) off. Its web search opens pages by address too, and only `cached` never fetches one live (0.179.0). */
export const GUEST_CONFINED_CODEX_ARGS = [
  "-c", "features.shell_tool=false", "-c", "features.unified_exec=false", "-c", "features.view_image=false", "-c", 'web_search="cached"',
] as const;

const CALL_FEATURES_OFF = [...TOOL_FEATURES_OFF, "multi_agent_v2"];
export const CALL_CODEX_ARGS = [...CALL_FEATURES_OFF.flatMap((name) => ["-c", `features.${name}=false`]), "-c", "agents.enabled=false",
  "-c", "tools.experimental_request_user_input.enabled=false", "-c", 'web_search="disabled"'];

export function codexShellDisabled(config: unknown): boolean {
  const features = plainRecord(plainRecord(config)?.features);
  return features?.shell_tool === false && features?.unified_exec === false && features?.view_image === false;
}

export function codexOpensNoLivePage(config: unknown): boolean {
  const mode = plainRecord(config)?.web_search;
  return mode === "cached" || mode === "disabled";
}

export function codexHasOnly(ownServers: ReadonlySet<string>, config: unknown): boolean {
  const { features, web_search, agents, mcp_servers } = plainRecord(config) ?? {};
  return CALL_FEATURES_OFF.every((name) => plainRecord(features)?.[name] === false) && web_search === "disabled" && plainRecord(agents)?.enabled === false
    && Object.entries(plainRecord(mcp_servers) ?? {}).every(([name, server]) => ownServers.has(name) || plainRecord(server)?.enabled === false);
}
