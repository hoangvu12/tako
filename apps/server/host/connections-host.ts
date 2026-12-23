import type { McpServerSpec } from "../contracts.ts";
import { type McpOAuthManager, withoutPendingSignIn } from "../mcp-oauth.ts";
import { engineMcpSignIn } from "../mcp-oauth-proxy.ts";

type McpBot = { id: string; name: string; mcpServers?: string[]; mcpServersOff?: string[] };

export interface ConnectionsHostDeps {
  mcpOAuth: McpOAuthManager;
  botMcp(bot: McpBot): Record<string, McpServerSpec>;
}

export const createConnectionsHost = ({ mcpOAuth, botMcp }: ConnectionsHostDeps) => ({
  turnMcp: (bot: McpBot): Promise<Record<string, McpServerSpec>> => engineMcpSignIn(botMcp(bot), mcpOAuth),
  engineMcp: (bot: McpBot): Record<string, McpServerSpec> => withoutPendingSignIn(botMcp(bot), mcpOAuth),
});
