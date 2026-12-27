import type { z } from "zod";

import { VOICE_SERVICE_IDS, type DictationServiceId, type ElevenLabsAgent, type ModelChoices, type Speed, type SpeedChoice, type VoiceServiceId, type VoiceSettings } from "../../../packages/shared/voice-services.ts";
import type { AppConfig } from "../config.ts";
import { keyHint } from "../key-hint.ts";
import { anyKeyMustComeFromHome } from "../keys-away.ts";
import type { modelPickChangesSchema } from "./config.ts";
import type { OpenCall, Picks } from "./contract.ts";
import { agentInUse } from "./elevenlabs-agents.ts";
import { wordsToHear } from "./words.ts";

const IDLE_MINUTES = 5;
type AnyService = VoiceServiceId | DictationServiceId;
type KeyedConfig = Pick<AppConfig, "voice" | "tts" | "openai" | "xai" | "groq">;

const KEYS: Readonly<Record<Exclude<AnyService, "local">, { homeKeyItem: string; of(cfg: KeyedConfig): string | undefined }>> = {
  deepgram: { homeKeyItem: "deepgram", of: (cfg) => cfg.tts?.deepgramKey },
  gemini: { homeKeyItem: "geminiTts", of: (cfg) => cfg.tts?.geminiKey },
  elevenlabs: { homeKeyItem: "elevenlabs", of: (cfg) => cfg.tts?.key },
  openai: { homeKeyItem: "openai", of: (cfg) => cfg.openai?.key },
  xai: { homeKeyItem: "xai", of: (cfg) => cfg.xai?.key },
  groq: { homeKeyItem: "groq", of: (cfg) => cfg.groq?.key },
  assemblyai: { homeKeyItem: "assemblyAi", of: (cfg) => cfg.tts?.assemblyAiKey },
  sarvam: { homeKeyItem: "sarvam", of: (cfg) => cfg.voice?.sarvamKey },
  soniox: { homeKeyItem: "soniox", of: (cfg) => cfg.voice?.sonioxKey },
  "own-server": { homeKeyItem: "ownSpeechServer", of: (cfg) => cfg.voice?.ownServerKey },
};

export const serviceKey = (cfg: KeyedConfig, id: AnyService): string => (id === "local" ? "" : KEYS[id].of(cfg)?.trim() ?? "");
export const serviceKeyIsAway = (id: AnyService): boolean => id !== "local" && anyKeyMustComeFromHome(KEYS[id].homeKeyItem);
export const serviceKeyHint = (cfg: KeyedConfig, id: AnyService): { last4?: string } => keyHint(serviceKey(cfg, id));

export const isSetUp = (cfg: KeyedConfig, id: AnyService): boolean =>
  id === "local" || (id === "own-server" ? Boolean(cfg.voice?.ownServerUrl) : Boolean(serviceKey(cfg, id)));

export const lacksAgent = (cfg: KeyedConfig, id: VoiceServiceId): boolean => id === "elevenlabs" && !agentInUse(cfg.voice ?? {});

export function ownAgent(cfg: KeyedConfig, id: VoiceServiceId): ElevenLabsAgent | null {
  const { elevenLabsOwn: own } = cfg.voice ?? {};
  return id === "elevenlabs" && own && agentInUse(cfg.voice ?? {})?.whose === "own" ? { id: own.agentId, name: own.name } : null;
}

export function callServiceOf(cfg: KeyedConfig, available: readonly VoiceServiceId[]): VoiceServiceId | "local" | null {
  const ready = available.filter((id) => !lacksAgent(cfg, id));
  return cfg.voice?.callService ?? ready.find((id) => serviceKey(cfg, id)) ?? ready.find(serviceKeyIsAway) ?? null;
}

export function voiceSettingsFor(cfg: KeyedConfig, available: readonly VoiceServiceId[]): VoiceSettings {
  return {
    callService: callServiceOf(cfg, available),
    dictationService: cfg.voice?.dictationService ?? null,
    language: cfg.voice?.language ?? "auto",
    readTypedReplies: cfg.voice?.readTypedReplies ?? true,
    idleMinutes: cfg.voice?.idleMinutes ?? IDLE_MINUTES,
    models: cfg.voice?.models ?? {},
    pause: cfg.voice?.pause ?? "normal",
    words: cfg.voice?.words ?? [],
    ownServerUrl: cfg.voice?.ownServerUrl ?? "",
    ownServerModel: cfg.voice?.ownServerModel ?? "",
    elevenLabsAgent: agentInUse(cfg.voice ?? {})?.id ?? null,
  };
}

export const picksFor = (cfg: KeyedConfig, id: AnyService): Picks => Object.entries(cfg.voice?.models ?? {}).find(([service]) => service === id)?.[1] ?? {};

export const callSettingsFor = (cfg: KeyedConfig, id: VoiceServiceId): Pick<OpenCall, "picks" | "pause" | "words"> =>
  ({ picks: picksFor(cfg, id), pause: cfg.voice?.pause ?? "normal", words: wordsToHear(cfg.voice?.words ?? []) });

export function withPicks(saved: ModelChoices, changes: z.output<typeof modelPickChangesSchema>): ModelChoices {
  const picks = VOICE_SERVICE_IDS.map((id) => [id, Object.entries({ ...saved[id], ...changes[id] }).flatMap(([use, model]) => model ? [[use, model]] : [])] as const);
  return Object.fromEntries(picks.filter(([, of]) => of.length).map(([id, of]) => [id, Object.fromEntries(of)]));
}

export function speedFor(saved: string | undefined, choice: SpeedChoice): Speed {
  const speed = Number(saved) || 1;
  if (choice.kind === "words") return speed < 1 ? "slower" : speed > 1 ? "faster" : "normal";
  if (choice.kind === "stops") return choice.stops.reduce((near, stop) => (Math.abs(stop - speed) < Math.abs(near - speed) ? stop : near));
  return Math.min(choice.max, Math.max(choice.min, speed));
}
