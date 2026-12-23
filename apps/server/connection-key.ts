import { LM_STUDIO_PLACEHOLDER_KEY, NO_KEY } from "../../packages/shared/model-providers.ts";
import type { InstanceConfig, InstanceConfigMap } from "./contracts.ts";
import { ANTHROPIC_CONNECTION_PREFIX } from "./model-providers.ts";
import { endpointDisplayUrl, isAddedEndpoint } from "./openai-compat-endpoints.ts";

const NO_KEYS: ReadonlySet<string> = new Set([NO_KEY, LM_STUDIO_PLACEHOLDER_KEY]);

interface AddedConnection { provider: "openaiCompat" | "anthropic"; key?: string; url?: string; model?: string }

/** A server or provider the person added with a key of its own; null for every other AI. */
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

/** The engine list with what the screen shows of an added connection: its address, and whether it has a key, never the key. */
export function withAddedConnections(described: unknown, configs: InstanceConfigMap): unknown {
  if (!Array.isArray(described)) return described;
  return described.map((instance: { instanceId: string }) => {
    const entry = configs[instance.instanceId];
    const connection = addedConnection(instance.instanceId, entry);
    if (!connection) return instance;
    const url = connection.provider === "openaiCompat" && endpointDisplayUrl(entry!.config);
    return { ...instance, ...(url ? { url } : {}), connectionKey: !connection.key || NO_KEYS.has(connection.key) ? "none" : "saved" };
  });
}
