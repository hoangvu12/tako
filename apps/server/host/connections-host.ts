import type * as Composio from "../composio.ts";
import type { AppConfig } from "../config.ts";
import { APP_TOOL_NAMES_ENV, APP_TOOLS_ENV, appToolsFor } from "../connector-app-tools.ts";
import type { McpServerSpec } from "../contracts.ts";
import { type McpOAuthManager, withoutPendingSignIn } from "../mcp-oauth.ts";
import { engineMcpSignIn } from "../mcp-oauth-proxy.ts";
import type { ConnectorScopes } from "../../../packages/shared/connector-scopes.ts";

type Bot = { id: string; name: string; connectorTools?: Parameters<typeof Composio.mcpIntegration>[1]["connectorTools"]; connectorScopes?: ConnectorScopes };
type Integration = { command: string; args: string[]; env: Record<string, string> };
type McpBot = { id: string; name: string; mcpServers?: string[] };

export interface ConnectionsHostDeps {
  cfg: () => AppConfig;
  harnessUrl: string;
  mint(capability: { botId: string; threadId: string; generation: string }): string;
  mcpOAuth: McpOAuthManager;
  botMcp(bot: McpBot): Record<string, McpServerSpec>;
  appSignInOpen?(): boolean;
  composio: Pick<typeof Composio, "configured" | "mcpIntegration" | "connectedServices">;
}

const APPS_FRESH_MS = 60_000, APPS_RETRY_MS = 10_000, FIRST_APPS_WAIT_MS = 3_000;

export function createConnectionsHost(deps: ConnectionsHostDeps) {
  const entry: { at: number; apps: string[] | null; reading: Promise<void> | null; changed: boolean } = { at: -Infinity, apps: null, reading: null, changed: false };
  const appsConnected = async (): Promise<string[]> => {
    const changing = entry.changed || deps.appSignInOpen?.() === true;
    const read = () => deps.composio.connectedServices(deps.cfg()).then((services) => {
      entry.apps = Object.entries(services).filter(([, state]) => state.connected).map(([slug]) => slug);
    }, () => {}).finally(() => { entry.at = Date.now(); });
    if (changing || (!entry.reading && Date.now() - entry.at >= (entry.apps ? APPS_FRESH_MS : APPS_RETRY_MS))) {
      entry.changed = false;
      const reading: Promise<void> = (entry.reading ? entry.reading.then(read) : read()).finally(() => { if (entry.reading === reading) entry.reading = null; });
      entry.reading = reading;
    }
    if ((!entry.apps || changing) && entry.reading) {
      await Promise.race([entry.reading, new Promise<void>((resolve) => { setTimeout(resolve, FIRST_APPS_WAIT_MS).unref?.(); })]);
    }
    return entry.apps ?? [];
  };
  const withAppTools = async (bridge: Integration, bot: Bot, names: "dotted" | "plain"): Promise<Integration> => {
    const tools = appToolsFor(bot, await appsConnected());
    return tools.length ? { ...bridge, env: { ...bridge.env, [APP_TOOLS_ENV]: JSON.stringify(tools), [APP_TOOL_NAMES_ENV]: names } } : bridge;
  };

  return {
    primeApps(): void {
      if (deps.composio.configured(deps.cfg())) void appsConnected();
    },
    appsChanged(): void {
      entry.changed = true;
    },

    async appsIntegrations(bot: Bot, threadId: string, generation: string, names: "dotted" | "plain" = "plain"): Promise<{ composio?: Integration }> {
      const bridge = await deps.composio.mcpIntegration(deps.cfg(), { harnessUrl: deps.harnessUrl, botId: bot.id, threadId, connectorTools: bot.connectorTools, commsToken: deps.mint({ botId: bot.id, threadId, generation }) });
      return bridge ? { composio: await withAppTools(bridge, bot, names) } : {};
    },

    turnMcp(bot: McpBot): Promise<Record<string, McpServerSpec>> {
      return engineMcpSignIn(deps.botMcp(bot), deps.mcpOAuth);
    },

    engineMcp(bot: McpBot): Record<string, McpServerSpec> {
      return withoutPendingSignIn(deps.botMcp(bot), deps.mcpOAuth);
    },
  };
}
