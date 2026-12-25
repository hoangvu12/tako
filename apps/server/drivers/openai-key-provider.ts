// What the providers that take an API key over the OpenAI chat contract share: their settings and their live model list.
import { z } from "zod";
import type { ModelCatalog } from "../contracts.ts";
import { requireHttpsOrLoopback } from "../provider-key-check.ts";

export type KeyProviderConfig = { url: string; model?: string; tools?: boolean };

export function keyProviderConfig(defaultUrl: string, label: string) {
  const schema = z.object({
    url: z.string().trim().url().default(defaultUrl),
    model: z.string().trim().min(1).optional(),
    tools: z.boolean().optional(),
  });
  return (raw: unknown): KeyProviderConfig => {
    const config = schema.parse(raw ?? {});
    config.url = config.url.replace(/\/+$/, "");
    requireHttpsOrLoopback(config.url, label);
    return config;
  };
}

export const listedRows = (answer: unknown): unknown[] => z.object({ data: z.array(z.unknown()) }).parse(answer).data;

/** The built-in list until the account's own `/models` answers, with the configured model always on it. */
export function keyProviderModels({ config, apiKey, defaults, read, preferred, configuredLabel }: {
  config: KeyProviderConfig;
  apiKey: string;
  defaults: ModelCatalog;
  read: (answer: unknown) => ModelCatalog["options"];
  preferred?: (options: ModelCatalog["options"]) => string | undefined;
  configuredLabel?: (id: string) => string;
}) {
  const withConfiguredModel = (options: ModelCatalog["options"]): ModelCatalog => {
    const chosen = config.model ?? preferred?.(options) ?? defaults.default;
    if (config.model && !options.some((option) => option.id === config.model)) {
      options = [{ id: config.model, label: configuredLabel?.(config.model) ?? config.model }, ...options];
    }
    return { default: options.some((option) => option.id === chosen) ? chosen : options[0].id, options };
  };
  let catalog = withConfiguredModel(defaults.options);
  const refreshModels = async () => {
    if (!apiKey) return;
    try {
      const response = await fetch(`${config.url}/models`, {
        headers: { authorization: `Bearer ${apiKey}` },
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) return;
      const options = read(await response.json());
      if (options.length) catalog = withConfiguredModel(options);
    } catch {}
  };
  if (apiKey) void refreshModels();
  return { models: () => catalog, refreshModels };
}
