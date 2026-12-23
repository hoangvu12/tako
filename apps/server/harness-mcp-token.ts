/** The plain app tools this turn lists. An engine reads a server's list once per session, so a session starts anew when it changes. */
export const APP_TOOLS_ENV = "DUSK_APP_TOOLS";

/** Codex starts every MCP server from one shared environment, so each harness family needs its own token variable. */
export function harnessMcpTokenEnv(kind: "browser" | "computer" | "data" | "email" | "connectors"): string {
  return `DUSK_MCP_TOKEN_${kind.toUpperCase()}`;
}
