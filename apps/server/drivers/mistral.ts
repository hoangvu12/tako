import { z } from "zod";
import type { ModelCatalog, ProviderDriver } from "../contracts.ts";
import { createOpenAIChatRuntime } from "./openai-chat.ts";
import { keyProviderConfig, keyProviderModels, listedRows, type KeyProviderConfig } from "./openai-key-provider.ts";

const DEFAULT_URL = "https://api.mistral.ai/v1";
const DEFAULT_MODELS: ModelCatalog = {
  default: "mistral-large-latest",
  options: [
    { id: "mistral-large-latest", label: "Mistral Large (latest)" },
    { id: "mistral-small-latest", label: "Mistral Small (latest)" },
  ],
};
const decodeConfig = keyProviderConfig(DEFAULT_URL, "Mistral");

const modelCard = z.object({
  id: z.string().min(1),
  name: z.string().nullable().optional(),
  aliases: z.array(z.string()).optional(),
  archived: z.boolean().optional(),
  capabilities: z.object({ completion_chat: z.boolean().optional() }).optional(),
  max_context_length: z.number().int().positive().optional(),
});

/** Mistral can return plain text or a list of typed content chunks. */
function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((chunk) => chunk?.type === "text" && typeof chunk.text === "string" ? chunk.text : "").join("");
}

export const MistralDriver: ProviderDriver<KeyProviderConfig> = {
  driverKind: "mistral",
  metadata: { displayName: "Mistral (API)", supportsMultipleInstances: true, access: "api" },
  models: DEFAULT_MODELS,
  install: {
    docsUrl: "https://console.mistral.ai/api-keys",
    settings: "connections",
    signInCommand: "Save a Mistral API key in Settings → Models → API keys, or set MISTRAL_API_KEY on the server.",
  },
  decodeConfig,
  defaultConfig: () => decodeConfig({}),
  async create(input) {
    const { config } = input;
    const apiKey = (input.environment.MISTRAL_API_KEY ??
      (config.url === DEFAULT_URL ? process.env.MISTRAL_API_KEY : undefined) ?? "").trim();
    const { models, refreshModels } = keyProviderModels({
      config, apiKey, defaults: DEFAULT_MODELS,
      read: (answer) => {
        const rows = Array.isArray(answer) ? answer : listedRows(answer);
        const options: ModelCatalog["options"] = [];
        const seen = new Set<string>();
        for (const row of rows) {
          const parsed = modelCard.safeParse(row);
          if (!parsed.success || parsed.data.archived || parsed.data.capabilities?.completion_chat === false) continue;
          const card = parsed.data;
          for (const id of [card.id, ...(card.aliases ?? [])]) {
            if (!id.trim() || seen.has(id)) continue;
            seen.add(id);
            options.push({ id, label: id === card.id ? card.name?.trim() || id : id,
              ...(card.max_context_length ? { contextWindow: card.max_context_length } : {}) });
          }
        }
        return options;
      },
    });
    return createOpenAIChatRuntime({
      input, driverKind: "mistral", apiKey, apiUrl: config.url,
      tools: config.tools, models, refreshModels, contentText,
      imageInput: (model) => /pixtral|mistral-(?:medium|small)/i.test(model),
      requestBody: (model, messages, stream) => ({ model, messages, stream }),
      httpErrorLabel: "Mistral",
      missingKeyError: "Save a Mistral API key in Settings → Models → API keys, or set MISTRAL_API_KEY.",
      unavailableReason: "No Mistral API key: open Settings → Models → API keys.",
      timeoutMs: 180_000, billing: "metered", includeUsageInCompleted: true,
      nativeLog: {
        source: "mistral.chat.completions",
        outgoing: (_turn, messages, model) => ({ model, messageCount: messages.length }),
        incoming: ({ text, usage }) => ({ textLength: text.length, usage }),
      },
    });
  },
};
