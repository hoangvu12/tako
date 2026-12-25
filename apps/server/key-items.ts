import { z } from "zod";

import type { AppConfig } from "./config.ts";

interface KeyKind { name: string; secret: string; address?: string; with?: readonly string[] }
const KEY_KINDS: Readonly<Record<string, KeyKind>> = {
  xai: { name: "xAI", secret: "xai.key", address: "xai.url" },
  mistral: { name: "Mistral", secret: "mistral.key" },
  cerebras: { name: "Cerebras", secret: "cerebras.key" },
  treg: { name: "treg", secret: "treg.key" },
  groq: { name: "Groq", secret: "groq.key", address: "groq.url" },
  greenference: { name: "Greenference", secret: "greenference.key" },
  meta: { name: "Meta", secret: "meta.key", address: "meta.url" },
  deepseek: { name: "DeepSeek", secret: "deepseek.key" },
  anthropic: { name: "Anthropic", secret: "anthropic.key", address: "anthropic.url" },
  openaiCompat: { name: "OpenAI-compatible server", secret: "openaiCompat.key", address: "openaiCompat.url", with: ["openaiCompat.model", "openaiCompat.provider"] },
  openai: { name: "OpenAI", secret: "openai.key" },
  openrouter: { name: "OpenRouter", secret: "openrouter.key" },
  opencodeGo: { name: "OpenCode", secret: "opencodeGo.apiKey" },
  elevenlabs: { name: "ElevenLabs", secret: "tts.key" },
  fishAudio: { name: "Fish Audio", secret: "tts.fishKey" },
  geminiTts: { name: "Gemini", secret: "tts.geminiKey" },
  deepgram: { name: "Deepgram", secret: "tts.deepgramKey" },
  cartesia: { name: "Cartesia", secret: "tts.cartesiaKey" },
  assemblyAi: { name: "AssemblyAI", secret: "tts.assemblyAiKey" },
  liveKey: { name: "Live calls", secret: "live.key", address: "live.azureEndpoint", with: ["live.keyFor", "live.provider", "live.azureDeployment"] },
};
const PROVIDER_KEYS = "opencodeGo.providerKeys";

export const keyItemSchema = z.object({ id: z.string(), values: z.record(z.string(), z.string()), at: z.number(), from: z.string() });
export type KeyItem = z.infer<typeof keyItemSchema>;

const kindOf = (id: string): KeyKind => KEY_KINDS[id] ?? { name: id.split(".").at(-1)!, secret: id };
export const keyName = (id: string): string => kindOf(id).name;
export const keyPath = (id: string): string => kindOf(id).secret;
export const pathsOf = (id: string): string[] => { const { secret, address, with: along = [] } = kindOf(id); return [secret, ...(address ? [address] : []), ...along]; };
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const valueAt = (root: unknown, path: string) => path.split(".").reduce<unknown>((node, part) => isRecord(node) ? node[part] : undefined, root);
export const keyIn = (config: unknown, path: string): string => { const value = valueAt(config, path); return typeof value === "string" ? value.trim() : ""; };
function setAt(root: Record<string, unknown>, path: string, value: string | undefined): void {
  const [last, ...parents] = path.split(".").reverse();
  const parent = parents.reverse().reduce<Record<string, unknown>>((node, part) => (node[part] = isRecord(node[part]) ? { ...node[part] } : {}), root);
  if (value === undefined) delete parent[last!];
  else parent[last!] = value;
}

export const idsIn = (config: unknown): string[] => {
  const named = valueAt(config, PROVIDER_KEYS);
  return [...Object.keys(KEY_KINDS), ...(isRecord(named) ? Object.keys(named).map((name) => `${PROVIDER_KEYS}.${name}`) : [])];
};
export const valuesIn = (config: unknown, id: string): Record<string, string> =>
  Object.fromEntries(pathsOf(id).flatMap((path) => { const value = valueAt(config, path); return typeof value === "string" ? [[path, value]] : []; }));
export const filled = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim() !== ""));

export function addressOf({ id, values }: Pick<KeyItem, "id" | "values">): string | undefined {
  const { address } = kindOf(id);
  return address && values[address];
}

export function withKeys(config: AppConfig, items: readonly KeyItem[]): AppConfig {
  const next = { ...config } as Record<string, unknown>;
  for (const { values } of items) for (const [path, value] of Object.entries(values)) setAt(next, path, value);
  return next as AppConfig;
}

export function withoutKeys<T extends object>(config: T): T {
  const next = { ...config } as Record<string, unknown>;
  for (const id of idsIn(config)) for (const path of pathsOf(id)) if (valueAt(next, path) !== undefined) setAt(next, path, undefined);
  return next as T;
}

