import { z } from "zod";
import type { ModelCatalog, ProviderDriver } from "../contracts.ts";
import { createOpenAIChatRuntime } from "./openai-chat.ts";
import { keyProviderConfig, keyProviderModels, listedRows, type KeyProviderConfig } from "./openai-key-provider.ts";

const DEFAULT_URL = "https://api.cerebras.ai/v1";
// The account tier is unknown: use the shared free-tier limit, not paid 128K.
// https://inference-docs.cerebras.ai/models/overview
const DEFAULT_MODELS: ModelCatalog = {
  default: "gpt-oss-120b",
  options: [
    { id: "gpt-oss-120b", label: "GPT OSS 120B", contextWindow: 65536 },
    { id: "qwen-3.8-27b", label: "Qwen3.8 27B", contextWindow: 65536 },
  ],
};
const decodeConfig = keyProviderConfig(DEFAULT_URL, "Cerebras");

const modelCard = z.object({ id: z.string().min(1) });

/** Cerebras answers "Only 'text' content type can be used" for these. */
const TEXT_ONLY_MODELS = /^(?:gpt-oss|llama3\.1-8b|llama-3\.3-70b)/i;

export const CerebrasDriver: ProviderDriver<KeyProviderConfig> = {
  driverKind: "cerebras",
  metadata: { displayName: "Cerebras (API)", supportsMultipleInstances: true, access: "api" },
  models: DEFAULT_MODELS,
  install: {
    docsUrl: "https://cloud.cerebras.ai/",
    settings: "connections",
    signInCommand: "Save a Cerebras API key in Settings → Models → API keys, or set CEREBRAS_API_KEY on the server.",
  },
  decodeConfig,
  defaultConfig: () => decodeConfig({}),
  async create(input) {
    const { config } = input;
    const apiKey = (input.environment.CEREBRAS_API_KEY ??
      (config.url === DEFAULT_URL ? process.env.CEREBRAS_API_KEY : undefined) ?? "").trim();
    const known = new Map(DEFAULT_MODELS.options.map((option) => [option.id, option]));
    const { models, refreshModels } = keyProviderModels({
      config, apiKey, defaults: DEFAULT_MODELS,
      read: (answer) => {
        const rows = Array.isArray(answer) ? answer : listedRows(answer);
        const options: ModelCatalog["options"] = [];
        const seen = new Set<string>();
        for (const row of rows) {
          const parsed = modelCard.safeParse(row);
          if (!parsed.success || !parsed.data.id.trim() || seen.has(parsed.data.id)) continue;
          seen.add(parsed.data.id);
          options.push(known.get(parsed.data.id) ?? { id: parsed.data.id, label: parsed.data.id });
        }
        return options;
      },
    });
    return createOpenAIChatRuntime({
      input, driverKind: "cerebras", apiKey, apiUrl: config.url,
      tools: config.tools, models, refreshModels, reasoning: true,
      reasoningReplayField: "reasoning",
      imageInput: (model) => !TEXT_ONLY_MODELS.test(model),
      requestBody: (model, messages, stream) => ({
        model, messages, stream,
        ...(stream ? { stream_options: { include_usage: true } } : {}),
      }),
      httpErrorLabel: "Cerebras",
      missingKeyError: "Save a Cerebras API key in Settings → Models → API keys, or set CEREBRAS_API_KEY.",
      unavailableReason: "No Cerebras API key: open Settings → Models → API keys.",
      timeoutMs: 180_000, billing: "metered", includeUsageInCompleted: true,
      nativeLog: {
        source: "cerebras.chat.completions",
        outgoing: (_turn, messages, model) => ({ model, messageCount: messages.length }),
        incoming: ({ text, reasoning, usage }) => ({ textLength: text.length, reasoningLength: reasoning.length, usage }),
      },
    });
  },
};
