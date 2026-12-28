import type { z } from "zod";

import type { BuiltInPresetId, Hears, Mix, SpeakingId } from "../../../packages/shared/voice-presets.ts";
import { VOICE_SERVICE_IDS, type DictationServiceId, type ElevenLabsAgent, type ModelChoices, type Speed, type SpeedChoice, type Voice, type VoiceServiceId, type VoiceSettings } from "../../../packages/shared/voice-services.ts";
import type { VoiceListId } from "../../../packages/shared/wire.ts";
import type { AppConfig } from "../config.ts";
import { keyHint } from "../key-hint.ts";
import { anyKeyMustComeFromHome } from "../keys-away.ts";
import { NO_PRESET, type modelPickChangesSchema, type VoiceConfig } from "./config.ts";
import type { KeyedCallService, OpenCall, Picks } from "./contract.ts";
import { agentInUse } from "./elevenlabs-agents.ts";
import { BUILT_IN_PARTS, callPicksOf, serviceHolding } from "./presets/built-in.ts";
import type { SaysSamples } from "./samples/samples.ts";
import type { SpeakingService } from "./speaking/contract.ts";
import { speedsOf } from "./speaking/sound.ts";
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

const callsStayOnThisComputer = ({ voice = {} }: KeyedConfig): boolean => voice.callPreset === "computer" || (voice.callPreset === undefined && voice.callService === "local");

export function callMixOf(cfg: KeyedConfig): Mix | null {
  const { voice = {} } = cfg, parts = callsStayOnThisComputer(cfg) ? BUILT_IN_PARTS.computer : voice.presets?.find(({ id }) => id === voice.callPreset)?.parts;
  return parts && !("live" in parts) && !serviceHolding(parts) ? parts : null;
}

interface CallChoice { preset: string; service: VoiceServiceId | "local"; ownPicks?: Picks }

function callChoice(cfg: KeyedConfig, available: readonly VoiceServiceId[]): CallChoice | null {
  const { callPreset, callService, presets = [] } = cfg.voice ?? {};
  if (callPreset === NO_PRESET) return null;
  const own = presets.find(({ id }) => id === callPreset), holding = own && serviceHolding(own.parts);
  if (own && holding) return { preset: own.id, service: holding, ownPicks: callPicksOf(own.parts) };
  const mix = own && callMixOf(cfg);
  if (mix) return { preset: own.id, service: mix.speaks.from };
  const builtIn = callPreset === "computer" ? "local" : VOICE_SERVICE_IDS.find((id) => id === callPreset);
  if (callPreset && !builtIn) return null;
  const ready = available.filter((id) => !lacksAgent(cfg, id));
  const service = builtIn ?? callService ?? ready.find((id) => serviceKey(cfg, id)) ?? ready.find(serviceKeyIsAway);
  return service ? { preset: builtInFor(service), service } : null;
}

const builtInFor = (service: VoiceServiceId | "local"): BuiltInPresetId => service === "local" ? "computer" : service;

export const callServiceOf = (cfg: KeyedConfig, available: readonly VoiceServiceId[]): VoiceServiceId | "local" | null => callChoice(cfg, available)?.service ?? null;
export const callPresetOf = (cfg: KeyedConfig, available: readonly VoiceServiceId[]): string | null => callChoice(cfg, available)?.preset ?? null;

export const choosing = (service: VoiceServiceId | "local"): VoiceConfig => ({ callService: service, callPreset: builtInFor(service) });

export const withoutLocalVoice = (cfg: KeyedConfig): VoiceConfig => (callsStayOnThisComputer(cfg) ? { callPreset: null, callService: null } : {});

export function callsHear(cfg: KeyedConfig, available: readonly VoiceServiceId[]): Hears | null {
  const inUse = callPresetOf(cfg, available);
  const parts = cfg.voice?.presets?.find(({ id }) => id === inUse)?.parts ?? Object.entries(BUILT_IN_PARTS).find(([id]) => id === inUse)?.[1];
  return parts && !("live" in parts) ? parts.hears : null;
}

export const dictationHearsOf = (cfg: KeyedConfig, available: readonly VoiceServiceId[]): Hears | null => cfg.voice?.dictationHears ?? callsHear(cfg, available);

export interface Speakers { services: readonly KeyedCallService[]; speaking: readonly SpeakingService[] }
interface SpeaksOnCalls { saysSamples?: SaysSamples; list: VoiceListId; speeds: SpeedChoice; usualVoice: string | null | undefined; hasKey: boolean; voices(signal: AbortSignal): Promise<readonly Voice[]> }

export function speaksOnCalls(cfg: KeyedConfig, { services, speaking }: Speakers): SpeaksOnCalls | null {
  const mix = callMixOf(cfg);
  if (mix) {
    const { from, model } = mix.speaks, part = speaking.find(({ id }) => id === from), key = serviceKey(cfg, from);
    return part ? { ...(key ? { saysSamples: { part, model, key } } : {}), list: part.voiceList(model), speeds: speedsOf(part, model, key), usualVoice: part.usualVoice, hasKey: from === "local" || key !== "", voices: (signal) => part.voices(key, signal, model) } : null;
  }
  const held = callServiceOf(cfg, services.map(({ id }) => id)), service = services.find(({ id }) => id === held);
  if (!service) return null;
  const key = serviceKey(cfg, service.id), part = speaking.find(({ id }) => id === service.id);
  return { ...(part && key ? { saysSamples: { part, model: callSettingsFor(cfg, service.id, []).picks.voice, key } } : {}), list: service.id, speeds: service.speeds({ language: cfg.voice?.language ?? "auto", voice: "" }), usualVoice: service.usualVoice, hasKey: key !== "", voices: (signal) => service.voices(key, signal) };
}

export function voiceSettingsFor(cfg: KeyedConfig, speakers: Speakers): VoiceSettings {
  const speaks = speaksOnCalls(cfg, speakers), available = speakers.services.map(({ id }) => id);
  return {
    callService: callServiceOf(cfg, available),
    speaks: speaks && { list: speaks.list, speeds: speaks.speeds, hasKey: speaks.hasKey },
    dictationHears: cfg.voice?.dictationHears ?? null,
    dictationThrough: dictationHearsOf(cfg, available)?.from ?? null,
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

export function picksWithWhatDictationHears(cfg: KeyedConfig, id: AnyService, available: readonly VoiceServiceId[]): Picks {
  const hears = dictationHearsOf(cfg, available);
  return { ...picksFor(cfg, id), ...(hears?.from === id && hears.model ? { hearing: hears.model } : {}) };
}

export function wordsFor(cfg: KeyedConfig, names: ReadonlyArray<string | undefined>): { words: string[]; personWroteWords: boolean } {
  const own = cfg.voice?.words ?? [];
  return { words: wordsToHear([...own, ...names]), personWroteWords: own.length > 0 };
}

export const callSettingsFor = (cfg: KeyedConfig, id: SpeakingId, names: ReadonlyArray<string | undefined>): Pick<OpenCall, "picks" | "pause" | "words" | "personWroteWords"> =>
  ({ picks: id === "local" ? {} : callChoice(cfg, [id])?.ownPicks ?? picksFor(cfg, id), pause: cfg.voice?.pause ?? "normal", ...wordsFor(cfg, names) });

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
