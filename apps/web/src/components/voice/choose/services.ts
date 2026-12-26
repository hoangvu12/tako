import { useEffect, useState, useSyncExternalStore } from "react";

import {
  VOICE_COMPANIES, type DictationServiceId, type ElevenLabsAgent, type ElevenLabsAgentRefusal, type ElevenLabsAgentState, type KeyVerdict, type ModelUse, type SpeedChoice, type Voice,
  type VoiceModels, type VoiceServiceId, type VoiceServiceStatus, type VoiceSettings,
} from "../../../../../../packages/shared/voice-services";
import { t } from "@/lib/i18n";
import { putConfig, sendSealed } from "@/lib/sealed-send";
import { api, ApiError } from "@/state/api";
import type { ConfigStatus } from "@/state/config-status";
import { useStore } from "@/state/store";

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

function useRemote<T>(store: Remote<T>, wanted = true): T | null {
  const value = useSyncExternalStore(store.subscribe, store.get, () => null);
  useEffect(() => { if (wanted) void store.refresh().catch(() => undefined); }, [store, wanted]);
  return wanted ? value : null;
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

const modelLists = new Map<string, Remote<VoiceModels>>();

function modelList(id: VoiceServiceId, use: ModelUse): Remote<VoiceModels> {
  const at = `${id}/${use}`;
  const list = modelLists.get(at) ?? remote(() => api<VoiceModels>(`/api/voice/services/${id}/models/${use}`));
  modelLists.set(at, list);
  return list;
}

export const useModels = (id: VoiceServiceId, use: ModelUse): VoiceModels | null => useRemote(modelList(id, use));
export const readModelsAgain = (id: VoiceServiceId, use: ModelUse): Promise<void> => modelList(id, use).refresh().catch(() => undefined);

const readEveryModelListAgain = (id: string): Promise<void[]> =>
  Promise.all([...modelLists].filter(([at]) => at.startsWith(`${id}/`)).map(([, list]) => list.refresh().catch(() => undefined)));

async function putServiceKey(id: KeyedServiceId, key: string): Promise<ConfigStatus> {
  const config = await putConfig(KEY_PATCH[id](key));
  await Promise.all([refreshVoiceServices(), readEveryModelListAgain(id)]);
  if (id === "elevenlabs") await Promise.all([agentForCalls.refresh(), ownAgents.refresh()].map((asked) => asked.catch(() => undefined)));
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

export type VoiceSettingsPatch = Partial<Pick<VoiceSettings, "callService" | "dictationService" | "language" | "readTypedReplies" | "idleMinutes" | "pause" | "words">>
  & { models?: Partial<Record<VoiceServiceId, Partial<Record<ModelUse, string | null>>>> };

export const saveVoiceSettings = (patch: VoiceSettingsPatch): Promise<VoiceSettings> =>
  api<{ voice: VoiceSettings }>("/api/voice/settings", { method: "PATCH", body: JSON.stringify(patch) }).then((answer) => answer.voice);

export function useVoiceSettings(): { voice: VoiceSettings | undefined; save(patch: VoiceSettingsPatch): Promise<void> } {
  const { state, dispatch } = useStore();
  const config = state.config;
  return {
    voice: config?.voice,
    save: async (patch) => {
      const voice = await saveVoiceSettings(patch);
      if (config) dispatch({ type: "configStatus", config: { ...config, voice } });
      if (patch.models) await refreshVoiceServices();
    },
  };
}

export function showModelPicked(id: VoiceServiceId, use: ModelUse, model: string | null): void {
  const list = modelList(id, use), shown = list.get();
  if (!shown || "setInAgent" in shown) return;
  const { models, recommended, trouble } = shown;
  list.set({ models, recommended, picked: model, inUse: model ?? recommended, ...(trouble ? { trouble } : {}) });
}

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
  size: number;
  model: { phase: "missing" | "ready" } | { phase: "downloading" | "unfinished" | "failed"; received: number; total: number };
  speeds: SpeedChoice;
  voices: readonly Voice[];
  defaultVoice: string;
}

const megabytes = (bytes: number): string => String(Math.round(bytes / 1_000_000));
export const downloadSize = (bytes: number): string => `${megabytes(bytes)} MB`;
export const downloadedSoFar = (received: number, whole: number): string => t("voice.local.progress", { done: megabytes(received), size: downloadSize(whole) });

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

export type AgentChoice = { whose: "tako" } | { whose: "own"; id: string };
export type OwnAgents = { agents: readonly ElevenLabsAgent[] } | { trouble: Exclude<ElevenLabsAgentRefusal["reason"], "not-ready"> };

const AGENT = "/api/voice/elevenlabs/agent";
const agentForCalls = remote(() => api<ElevenLabsAgentState>(AGENT));
const ownAgents = remote(() => api<OwnAgents>(`${AGENT}s`));

export const useAgentForCalls = (wanted: boolean): ElevenLabsAgentState | null => useRemote(agentForCalls, wanted);
export const useOwnAgents = (wanted: boolean): OwnAgents | null => useRemote(ownAgents, wanted);

async function changeAgent(method: "PUT" | "DELETE", path: string, choice?: AgentChoice): Promise<ElevenLabsAgentState> {
  const state = await api<ElevenLabsAgentState>(path, { method, ...(choice ? { body: JSON.stringify(choice) } : {}) });
  agentForCalls.set(state);
  await Promise.all([refreshVoiceServices(), readEveryModelListAgain("elevenlabs")]);
  return state;
}

export const takeCallsWith = (choice: AgentChoice): Promise<ElevenLabsAgentState> => changeAgent("PUT", AGENT, choice);
export const stopTakingCalls = (): Promise<ElevenLabsAgentState> => changeAgent("DELETE", AGENT);
export const removeTakoAgent = (): Promise<ElevenLabsAgentState> => changeAgent("DELETE", "/api/voice/elevenlabs/tako-agent");

export const choiceOf = (agent: NonNullable<ElevenLabsAgentState["agent"]>): AgentChoice =>
  agent.whose === "own" ? { whose: "own", id: agent.id } : { whose: "tako" };

const isGone = ({ check }: ElevenLabsAgentState): boolean => check?.ok === false && check.reason === "gone";

export const agentTakingCalls = (state: ElevenLabsAgentState): ElevenLabsAgentState["agent"] => (isGone(state) ? null : state.agent);

export async function takeCallsWithChosenAgent(): Promise<ElevenLabsAgentState> {
  const { agent } = await api<ElevenLabsAgentState>(AGENT);
  return takeCallsWith(agent ? choiceOf(agent) : { whose: "tako" });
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
