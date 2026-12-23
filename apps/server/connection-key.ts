import { KEYLESS_SERVER_PLACEHOLDER_KEY, LM_STUDIO_PLACEHOLDER_KEY } from "../../packages/shared/model-providers.ts";
import type { InstanceConfig, InstanceConfigMap } from "./contracts.ts";
import { ANTHROPIC_CONNECTION_PREFIX } from "./model-providers.ts";
import { endpointDisplayUrl, isAddedEndpoint } from "./openai-compat-endpoints.ts";

const PLACEHOLDER_KEYS: ReadonlySet<string> = new Set([KEYLESS_SERVER_PLACEHOLDER_KEY, LM_STUDIO_PLACEHOLDER_KEY]);

interface AddedConnection { provider: "openaiCompat" | "anthropic"; key?: string; url?: string; model?: string }

export function addedConnection(instanceId: string, entry: InstanceConfig | undefined): AddedConnection | null {
  if (isAddedEndpoint(instanceId, entry)) {
    const { key, url, model, managedModels } = (entry!.config ?? {}) as { key?: string; url?: string; model?: string; managedModels?: string[] };
    return { provider: "openaiCompat", key, url, model: managedModels?.[0] ?? model };
  }
  if (entry?.driver !== "claudeAgent" || !instanceId.startsWith(ANTHROPIC_CONNECTION_PREFIX)) return null;
  const { ANTHROPIC_API_KEY: key, ANTHROPIC_BASE_URL: url, ANTHROPIC_MODEL: model } = entry.environment ?? {};
  return { provider: "anthropic", key, url, model };
}

export function setConnectionKey(entry: InstanceConfig, key: string): void {
  if (entry.driver === "openai-compat") entry.config = { ...entry.config as Record<string, unknown>, key };
  else entry.environment = { ...entry.environment, ANTHROPIC_API_KEY: key, ...(entry.environment?.ANTHROPIC_AUTH_TOKEN ? { ANTHROPIC_AUTH_TOKEN: key } : {}) };
}

type WithAddedConnection<T> = T & { url?: string; addedConnection?: { key: "saved" | "none" } };

export function withAddedConnections<T extends { instanceId: string }>(described: readonly T[], configs: InstanceConfigMap): WithAddedConnection<T>[] {
  return described.map((instance) => {
    const entry = configs[instance.instanceId];
    const connection = addedConnection(instance.instanceId, entry);
    if (!connection) return instance;
    const url = connection.provider === "openaiCompat" && endpointDisplayUrl(entry!.config);
    return { ...instance, ...(url ? { url } : {}), addedConnection: { key: !connection.key || PLACEHOLDER_KEYS.has(connection.key) ? "none" : "saved" } };
  });
}
