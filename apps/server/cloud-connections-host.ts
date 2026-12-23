import { createConnectionPrompt } from "./cloud-connections-prompt.ts";
import * as composio from "./composio.ts";
import type { AppConfig } from "./config.ts";
import type { ConnectionHandoffAnswer, ConnectionHandoffWhat } from "./login-handoff.ts";
import type { McpOAuthManager } from "./mcp-oauth.ts";
import { answerConnectorHandoff, type ConnectorSync } from "./connector-sync.ts";
import { answerSettingsHandoff, type SettingsSync } from "./settings-sync.ts";
import { SavedSecretsUnavailable } from "./saved-secrets.ts";
import type { HandedVaultSecret } from "./vault-copy.ts";

export interface CloudConnectionsHostDeps {
  config(): AppConfig;
  mcpOAuth: Pick<McpOAuthManager, "authState">;
  /** Connector sync, once it is made: what the desktop asks for it over the private port. */
  connectorSync?(): ConnectorSync | null;
  /** Settings sync, once it is made: the person's settings, secrets with them, over the private port only. */
  settingsSync?(): SettingsSync | null;
  vaultSecrets(): HandedVaultSecret[];
}

export function createCloudConnectionsHost(deps: CloudConnectionsHostDeps) {
  const mcpAuth = (name: string, url: string) => deps.mcpOAuth.authState(name, url);
  const composioConnected = async (slugs: string[]) =>
    Object.fromEntries(Object.entries(await composio.connectionStatus(deps.config(), slugs)).map(([slug, state]) => [slug, state.connected]));
  const prompt = createConnectionPrompt({ mcpServers: () => deps.config().mcpServers, mcpAuth, composioConnected });

  return {
    async handoff(what: ConnectionHandoffWhat): Promise<ConnectionHandoffAnswer> {
      if (what.kind === "connector") {
        const sync = deps.connectorSync?.();
        return sync ? answerConnectorHandoff(sync, what) : { ok: false, error: "Connectors are not ready on this computer yet." };
      }
      if (what.kind === "settings") {
        const sync = deps.settingsSync?.();
        return sync ? answerSettingsHandoff(sync, what) : { ok: false, error: "Settings are not ready on this computer yet." };
      }
      try {
        return { ok: true, vault: { secrets: deps.vaultSecrets() } };
      } catch (error) {
        return { ok: false, error: error instanceof SavedSecretsUnavailable ? error.message : "The Vault could not be read on this computer." };
      }
    },

    prompt,
  };
}
