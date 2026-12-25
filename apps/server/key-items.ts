import { z } from "zod";

import type { AppConfig } from "./config.ts";
import type { InstanceConfig } from "./contracts.ts";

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
  sarvam: { name: "Sarvam AI", secret: "voice.sarvamKey" },
  soniox: { name: "Soniox", secret: "voice.sonioxKey" },
  ownSpeechServer: { name: "Your own speech server", secret: "voice.ownServerKey", address: "voice.ownServerUrl", with: ["voice.ownServerModel"] },
};
const PROVIDER_KEYS = "opencodeGo.providerKeys";
const CONNECTION_ID_PREFIX = "instances.";
const ADDED_CONNECTION = /^(?:openai-compat|claude-api|api)-/u;
const KEY_IS_ON_HOME = "kept-on-home";
export const connectionId = (instanceId: string): string => `${CONNECTION_ID_PREFIX}${instanceId}`;
export const isConnection = (id: string): boolean => id.startsWith(CONNECTION_ID_PREFIX);

export const keyItemSchema = z.object({ id: z.string(), values: z.record(z.string(), z.string()), at: z.number(), from: z.string() });
export type KeyItem = z.infer<typeof keyItemSchema>;

const kindOf = (id: string): KeyKind => KEY_KINDS[id] ?? { name: id.split(".").at(-1)!, secret: id };
export const keyName = ({ id, values }: Pick<KeyItem, "id" | "values">): string => (isConnection(id) ? connectionIn(values[id]!).displayName : undefined) ?? kindOf(id).name;
export const keyPath = (id: string): string => kindOf(id).secret;
export const pathsOf = (id: string): string[] => { const { secret, address, with: along = [] } = kindOf(id); return [secret, ...(address ? [address] : []), ...along]; };
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const partsOf = (path: string): string[] => isConnection(path) ? ["instances", path.slice(CONNECTION_ID_PREFIX.length)] : path.split(".");
const valueAt = (root: unknown, path: string) => partsOf(path).reduce<unknown>((node, part) => isRecord(node) ? node[part] : undefined, root);
export const keyIn = (config: unknown, path: string): string => { const value = valueAt(config, path); return typeof value === "string" ? value.trim() : ""; };
function setAt(root: Record<string, unknown>, path: string, value: string | undefined): void {
  const [last, ...parents] = partsOf(path).reverse();
  const parent = parents.reverse().reduce<Record<string, unknown>>((node, part) => (node[part] = isRecord(node[part]) ? { ...node[part] } : {}), root);
  if (value === undefined) delete parent[last!];
  else parent[last!] = isConnection(path) ? connectionIn(value) : value;
}

const connectionIn = (value: string): InstanceConfig => JSON.parse(value) as InstanceConfig;
const hasOwnKey = (entry: unknown): boolean => keyIn(entry, "config.key") !== "" || keyIn(entry, "environment.ANTHROPIC_API_KEY") !== "";
export function setConnectionKey(entry: InstanceConfig, key: string): void {
  if (entry.driver === "openai-compat") entry.config = { ...entry.config as Record<string, unknown>, key };
  else entry.environment = { ...entry.environment, ANTHROPIC_API_KEY: key, ...(entry.environment?.ANTHROPIC_AUTH_TOKEN ? { ANTHROPIC_AUTH_TOKEN: key } : {}) };
}

export function withKeyPlaceholder({ id, values }: Pick<KeyItem, "id" | "values">): Record<string, string> {
  if (!isConnection(id)) return {};
  const entry = connectionIn(values[id]!);
  setConnectionKey(entry, KEY_IS_ON_HOME);
  return { [id]: JSON.stringify(entry) };
}

export const idsIn = (config: unknown): string[] => {
  const named = valueAt(config, PROVIDER_KEYS), instances = valueAt(config, "instances");
  return [...Object.keys(KEY_KINDS), ...(isRecord(named) ? Object.keys(named).map((name) => `${PROVIDER_KEYS}.${name}`) : []),
    ...(isRecord(instances) ? Object.keys(instances).filter((id) => ADDED_CONNECTION.test(id) && hasOwnKey(instances[id])).map(connectionId) : [])];
};
export const valuesIn = (config: unknown, id: string): Record<string, string> =>
  Object.fromEntries(pathsOf(id).flatMap((path) => { const value = valueAt(config, path); return typeof value === "string" ? [[path, value]] : isConnection(path) && isRecord(value) ? [[path, JSON.stringify(value)]] : []; }));
export const filled = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim() !== ""));

export function addressOf({ id, values }: Pick<KeyItem, "id" | "values">): string | undefined {
  if (isConnection(id)) {
    const entry = values[id] && connectionIn(values[id]);
    return keyIn(entry, "config.url") || keyIn(entry, "environment.ANTHROPIC_BASE_URL") || undefined;
  }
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

