import type { DictationServiceId, Speed, SpeedChoice, VoiceServiceId, VoiceSettings } from "../../../packages/shared/voice-services.ts";
import type { AppConfig } from "../config.ts";
import { keyHint } from "../key-hint.ts";
import { anyKeyMustComeFromHome } from "../keys-away.ts";

const IDLE_MINUTES = 5;
type AnyService = VoiceServiceId | DictationServiceId;
type KeyedConfig = Pick<AppConfig, "voice" | "tts" | "openai" | "xai" | "groq">;

/** Where each service's key is: its name in key-items.ts, for one that waits at home, and its value. */
const KEYS: Readonly<Record<Exclude<AnyService, "local">, { item: string; of(cfg: KeyedConfig): string | undefined }>> = {
  deepgram: { item: "deepgram", of: (cfg) => cfg.tts?.deepgramKey },
  gemini: { item: "geminiTts", of: (cfg) => cfg.tts?.geminiKey },
  elevenlabs: { item: "elevenlabs", of: (cfg) => cfg.tts?.key },
  openai: { item: "openai", of: (cfg) => cfg.openai?.key },
  xai: { item: "xai", of: (cfg) => cfg.xai?.key },
  groq: { item: "groq", of: (cfg) => cfg.groq?.key },
  assemblyai: { item: "assemblyAi", of: (cfg) => cfg.tts?.assemblyAiKey },
  sarvam: { item: "sarvam", of: (cfg) => cfg.voice?.sarvamKey },
  soniox: { item: "soniox", of: (cfg) => cfg.voice?.sonioxKey },
  "own-server": { item: "ownSpeechServer", of: (cfg) => cfg.voice?.ownServerKey },
};

export const serviceKey = (cfg: KeyedConfig, id: AnyService): string => (id === "local" ? "" : KEYS[id].of(cfg)?.trim() ?? "");
export const serviceKeyIsAway = (id: AnyService): boolean => id !== "local" && anyKeyMustComeFromHome(KEYS[id].item);
export const serviceKeyHint = (cfg: KeyedConfig, id: AnyService): { last4?: string } => keyHint(serviceKey(cfg, id));

/** The service picked for calls; before anyone picked, the first of `available` that has a key, or whose key waits at home. */
export function callServiceOf(cfg: KeyedConfig, available: readonly VoiceServiceId[]): VoiceServiceId | "local" | null {
  return cfg.voice?.callService ?? available.find((id) => serviceKey(cfg, id)) ?? available.find(serviceKeyIsAway) ?? null;
}

export function voiceSettingsFor(cfg: KeyedConfig, available: readonly VoiceServiceId[]): VoiceSettings {
  return {
    callService: callServiceOf(cfg, available),
    dictationService: cfg.voice?.dictationService ?? null,
    language: cfg.voice?.language ?? "auto",
    readTypedReplies: cfg.voice?.readTypedReplies ?? true,
    idleMinutes: cfg.voice?.idleMinutes ?? IDLE_MINUTES,
    ownServerUrl: cfg.voice?.ownServerUrl ?? "",
    ownServerModel: cfg.voice?.ownServerModel ?? "",
  };
}

/** A bot's saved speed (a number, one for every service) as this service can say it. */
export function speedFor(saved: string | undefined, choice: SpeedChoice): Speed {
  const speed = Number(saved) || 1;
  if (choice.kind === "words") return speed < 1 ? "slower" : speed > 1 ? "faster" : "normal";
  if (choice.kind === "stops") return choice.stops.reduce((near, stop) => (Math.abs(stop - speed) < Math.abs(near - speed) ? stop : near));
  return Math.min(choice.max, Math.max(choice.min, speed));
}
