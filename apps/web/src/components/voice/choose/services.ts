import { useEffect, useState, useSyncExternalStore } from "react";

import {
  VOICE_COMPANIES, type DictationServiceId, type KeyVerdict, type SpeedChoice, type Voice, type VoiceServiceId, type VoiceServiceStatus, type VoiceSettings,
} from "../../../../../../packages/shared/voice-services";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { putConfig, sendSealed } from "@/lib/sealed-send";
import { api, ApiError } from "@/state/api";
import type { ConfigStatus } from "@/state/config-status";

export type ServiceId = VoiceServiceId | DictationServiceId;
export type KeyedServiceId = Exclude<ServiceId, "local">;
export type CallChoice = VoiceServiceId | "local";

export const serviceName = (id: ServiceId): string =>
  id === "local" ? t("voice.local.name") : id === "own-server" ? t("voice.settings.ownServer") : VOICE_COMPANIES[id].name;

export const keyUrl = (id: KeyedServiceId): string | undefined => (id === "own-server" ? undefined : VOICE_COMPANIES[id].keyUrl);

export function serves(service: Pick<VoiceServiceStatus, "calls" | "dictation">): string {
  return service.calls && service.dictation ? t("voice.settings.serves.both") : service.calls ? t("voice.services.calls") : t("voice.services.dictation");
}

interface Remote<T> {
  get(): T | null;
  set(value: T): void;
  refresh(): Promise<void>;
  subscribe(changed: () => void): () => void;
}

function remote<T>(read: () => Promise<T>): Remote<T> {
  let value: T | null = null;
  let asked = 0;
  const watchers = new Set<() => void>();
  const set = (next: T) => {
    value = next;
    for (const changed of watchers) changed();
  };
  return {
    get: () => value,
    set: (next) => { asked++; set(next); },
    refresh: async () => {
      const mine = ++asked;
      const next = await read();
      if (mine === asked) set(next);
    },
    subscribe: (changed) => {
      watchers.add(changed);
      return () => watchers.delete(changed);
    },
  };
}

function useRemote<T>(store: Remote<T>): T | null {
  const value = useSyncExternalStore(store.subscribe, store.get, () => null);
  useEffect(() => { void store.refresh().catch(() => undefined); }, [store]);
  return value;
}

const services = remote(() => api<{ services: VoiceServiceStatus[] }>("/api/voice/services").then((answer) => answer.services));

export const useVoiceServices = (): readonly VoiceServiceStatus[] | null => useRemote(services);
export const refreshVoiceServices = (): Promise<void> => services.refresh().catch(() => undefined);

const KEY_PATCH: Readonly<Record<KeyedServiceId, (key: string) => Record<string, unknown>>> = {
  deepgram: (key) => ({ tts: { deepgramKey: key } }),
  gemini: (key) => ({ tts: { geminiKey: key } }),
  elevenlabs: (key) => ({ tts: { key } }),
  openai: (key) => ({ openai: { key } }),
  xai: (key) => ({ xai: { key } }),
  groq: (key) => ({ groq: { key } }),
  assemblyai: (key) => ({ tts: { assemblyAiKey: key } }),
  sarvam: (key) => ({ voice: { sarvamKey: key } }),
  soniox: (key) => ({ voice: { sonioxKey: key } }),
  "own-server": (key) => ({ voice: { ownServerKey: key } }),
};

async function putServiceKey(id: KeyedServiceId, key: string): Promise<ConfigStatus> {
  const config = await putConfig(KEY_PATCH[id](key));
  await refreshVoiceServices();
  return config;
}

export const saveServiceKey = (id: KeyedServiceId, key: string): Promise<ConfigStatus> => putServiceKey(id, key);
export const removeServiceKey = (id: KeyedServiceId): Promise<ConfigStatus> => putServiceKey(id, "");

export async function saveOwnServer(address: { ownServerUrl: string; ownServerModel: string }): Promise<ConfigStatus> {
  const config = await putConfig({ voice: address });
  await refreshVoiceServices();
  return config;
}

export function checkServiceKey(id: VoiceServiceId, key: string): Promise<KeyVerdict> {
  return sendSealed("key.test", ["voice", id], { key }, (sealed) =>
    api<KeyVerdict>(`/api/voice/services/${id}/check`, { method: "POST", body: JSON.stringify(sealed ? { sealed } : {}) }));
}

export type VoiceSettingsPatch = Partial<Pick<VoiceSettings, "callService" | "dictationService" | "language" | "readTypedReplies" | "idleMinutes">>;

export const saveVoiceSettings = (patch: VoiceSettingsPatch): Promise<VoiceSettings> =>
  api<{ voice: VoiceSettings }>("/api/voice/settings", { method: "PATCH", body: JSON.stringify(patch) }).then((answer) => answer.voice);

export type VoiceList = { voices: readonly Voice[] } | { trouble: "key" | "network" | "service" | "nothing-set-up" };

export async function voicesOf(id: VoiceServiceId): Promise<VoiceList> {
  try {
    return await api<VoiceList>(`/api/voice/services/${id}/voices`);
  } catch (error) {
    return { trouble: error instanceof ApiError && error.status === 409 ? "nothing-set-up" : "network" };
  }
}

export interface LocalVoice {
  available: boolean;
  model: { phase: "missing" | "ready" } | { phase: "downloading" | "failed"; received: number; total: number };
  downloadBytes: number;
  speeds: SpeedChoice;
  voices: ReadonlyArray<{ id: string; label: string }>;
  defaultVoice: string;
}

const local = remote(() => api<LocalVoice>("/api/voice/local"));
const LOCAL_POLL_MS = 700;

export function useLocalVoice(): LocalVoice | null {
  const found = useRemote(local);
  const downloading = found?.model.phase === "downloading";
  useEffect(() => {
    if (!downloading) return;
    const timer = setInterval(() => void local.refresh().catch(() => undefined), LOCAL_POLL_MS);
    return () => clearInterval(timer);
  }, [downloading]);
  return found;
}

const localAct = (path: string, method: "POST" | "DELETE") => async (): Promise<void> => {
  await api(path, { method, ...(method === "POST" ? { body: "{}" } : {}) });
  await local.refresh();
};

export const downloadLocalVoice = localAct("/api/voice/local/prepare", "POST");
export const cancelLocalVoice = localAct("/api/voice/local/cancel", "POST");
export const removeLocalVoice = localAct("/api/voice/local", "DELETE");

export const localVoices = (found: LocalVoice): Voice[] => found.voices.map(({ id, label }) => ({ id, name: label }));

export type AgentLack = "public" | "per-call-settings" | "job-tool";
export type AgentChoice = { kind: "tako" } | { kind: "own"; id: string };

export interface ElevenLabsAgents {
  agents: ReadonlyArray<{ id: string; name: string }>;
  tako: "none" | "added" | "deleted";
  inUse: AgentChoice | null;
}

const AGENTS = "/api/voice/services/elevenlabs";
const agents = remote(() => api<ElevenLabsAgents>(`${AGENTS}/agents`));

export const useElevenLabsAgents = (): ElevenLabsAgents | null => useRemote(agents);

export type AgentAnswer = { ok: true } | { ok: false; lacks: readonly AgentLack[] } | { ok: false; error: string };

async function sendCallAgent(agent: AgentChoice | null): Promise<AgentAnswer> {
  try {
    agents.set(await api<ElevenLabsAgents>(`${AGENTS}/agent`, { method: "POST", body: JSON.stringify({ agent }) }));
    return { ok: true };
  } catch (error) {
    const lacks = error instanceof ApiError && error.status === 409 ? error.body?.lacks : undefined;
    if (Array.isArray(lacks)) return { ok: false, lacks: lacks as AgentLack[] };
    return { ok: false, error: friendlyError(error) };
  }
}

export const pickCallAgent = (agent: AgentChoice): Promise<AgentAnswer> => sendCallAgent(agent);
export const stopUsingAgent = (): Promise<AgentAnswer> => sendCallAgent(null);

export async function removeTakoAgent(): Promise<void> {
  agents.set(await api<ElevenLabsAgents>(`${AGENTS}/agent`, { method: "DELETE" }));
}

export const speedLabel = (speed: number | "slower" | "normal" | "faster"): string =>
  typeof speed === "number" ? `${speed.toFixed(speed * 100 % 10 === 0 ? 1 : 2)}x` : t(`voice.speed.${speed}`);

export const speaks = (voice: Voice, language: string): boolean =>
  language === "auto" || !voice.languages || voice.languages.some((code) => code === language || code === language.split("-")[0]);

export function useServiceVoices(id: VoiceServiceId | null): VoiceList | null {
  const [found, setFound] = useState<{ id: VoiceServiceId; list: VoiceList } | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    void voicesOf(id).then((list) => { if (live) setFound({ id, list }); });
    return () => { live = false; };
  }, [id]);
  return found?.id === id ? found.list : null;
}
