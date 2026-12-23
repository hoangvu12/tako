export const APP_TOOLS_SESSION_KEY_ENV = "DUSK_APP_TOOLS";

/** Codex starts every MCP server from one shared environment, so each harness family needs its own token variable. */
export function harnessMcpTokenEnv(kind: "browser" | "computer" | "data" | "email" | "connectors"): string {
  return `DUSK_MCP_TOKEN_${kind.toUpperCase()}`;
}
