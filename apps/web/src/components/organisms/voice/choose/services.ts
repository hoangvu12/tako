import {
  VOICE_COMPANIES, type DictationServiceId, type ElevenLabsAgentState, type KeyVerdict, type ModelUse, type SavedModelUse, type SpeedChoice, type Voice,
  type VoiceServiceId, type VoiceServiceStatus, type VoiceSettings,
} from "../../../../../../../packages/shared/voice-services";
import type { VoiceListId, VoicesInUse } from "../../../../../../../packages/shared/wire";
import { activeLocale, t } from "@/lib/i18n";
import { putConfig, sendSealed } from "@/lib/sealed-send";
import type { ConfigStatus } from "@/state/config-status";
import {
  agentInUseNow, askVoiceAgain, changeAgentInUse, changeVoiceFiles, checkKeyOf, saveVoiceChoices, useAgentsOfThePerson, useServiceModels,
  useVoiceOnThisComputer, useVoiceServiceList, useVoicesOfThePresetInUse, type AgentChoice, type LocalVoice, type ModelOnThisComputer, type OwnAgents,
} from "@/state/server-data/voice";
import { useStore } from "@/state/store";

export type { AgentChoice, LocalVoice, ModelOnThisComputer, OwnAgents };

export type ServiceId = VoiceServiceId | DictationServiceId;
export type KeyedServiceId = Exclude<ServiceId, "local">;
export type CallChoice = VoiceServiceId | "local";

export const serviceName = (id: ServiceId): string =>
  id === "local" ? t("voice.local.name") : id === "own-server" ? t("voice.settings.ownServer") : VOICE_COMPANIES[id].name;

export const keyUrl = (id: KeyedServiceId): string | undefined => (id === "own-server" ? undefined : VOICE_COMPANIES[id].keyUrl);

export function serves(service: Pick<VoiceServiceStatus, "calls" | "dictation">): string {
  return service.calls && service.dictation ? t("voice.settings.serves.both") : service.calls ? t("voice.services.calls") : t("voice.services.dictation");
}

export const useVoiceServices = (isWanted = true): readonly VoiceServiceStatus[] | null => useVoiceServiceList(isWanted).value?.services ?? null;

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

export function useModels(id: VoiceServiceId, use: ModelUse) {
  const hasItsKey = useVoiceServices()?.some((service) => service.id === id && service.configured) ?? false;
  return useServiceModels(hasItsKey ? id : null, use);
}

const thenShownAgain = (saved: Promise<ConfigStatus>): Promise<ConfigStatus> => saved.finally(askVoiceAgain);
const putServiceKey = (id: KeyedServiceId, key: string): Promise<ConfigStatus> => thenShownAgain(putConfig(KEY_PATCH[id](key)));

export const saveServiceKey = (id: KeyedServiceId, key: string): Promise<ConfigStatus> => putServiceKey(id, key);
export const removeServiceKey = (id: KeyedServiceId): Promise<ConfigStatus> => putServiceKey(id, "");

export const saveOwnServer = (address: { ownServerUrl: string; ownServerModel: string }): Promise<ConfigStatus> => thenShownAgain(putConfig({ voice: address }));

export function checkServiceKey(id: VoiceServiceId, key: string): Promise<KeyVerdict> {
  return sendSealed("key.test", ["voice", id], { key }, (sealed) => checkKeyOf(id, sealed));
}

export type VoiceSettingsPatch = Partial<Pick<VoiceSettings, "callService" | "dictationHears" | "language" | "readTypedReplies" | "idleMinutes" | "pause" | "words">>
  & { models?: Partial<Record<VoiceServiceId, Partial<Record<SavedModelUse, string | null>>>> };

export const saveVoiceSettings = (patch: VoiceSettingsPatch): Promise<VoiceSettings> => saveVoiceChoices(patch);

export function useVoiceSettings(): { voice: VoiceSettings | undefined; save(patch: VoiceSettingsPatch): Promise<void> } {
  const { state, dispatch } = useStore();
  const config = state.config;
  return {
    voice: config?.voice,
    save: async (patch) => {
      const voice = await saveVoiceSettings(patch);
      if (config) dispatch({ type: "configStatus", config: { ...config, voice } });
    },
  };
}

export interface CallVoices {
  list: VoiceListId;
  speeds: SpeedChoice;
  read: VoicesInUse | "loading" | "failed" | "no-key";
  readAgain(): void;
}

export function useCallVoices(): CallVoices | null {
  const speaks = useStore().state.config?.voice?.speaks ?? null;
  const { value, failed, askAgain } = useVoicesOfThePresetInUse(speaks?.hasKey ? speaks.list : null);
  if (!speaks) return null;
  const inUse = value?.inUse?.list === speaks.list ? value.inUse : null;
  return {
    list: speaks.list, speeds: speaks.speeds,
    read: !speaks.hasKey ? "no-key" : inUse ? (inUse.trouble ? "failed" : inUse) : failed ? "failed" : "loading",
    readAgain: () => void askAgain(),
  };
}

const megabytes = (bytes: number): number => Math.round(bytes / 1_000_000);
const countsInGigabytes = (bytes: number): boolean => megabytes(bytes) >= 1_000;
export const downloadSize = (bytes: number): string =>
  countsInGigabytes(bytes) ? `${new Intl.NumberFormat(activeLocale(), { maximumFractionDigits: 1 }).format(bytes / 1_000_000_000)} GB` : `${megabytes(bytes)} MB`;
export const sizesSoFar = (received: number, whole: number): { done: string; size: string } =>
  ({ done: countsInGigabytes(whole) ? downloadSize(received) : String(megabytes(received)), size: downloadSize(whole) });
export const downloadedSoFar = (received: number, whole: number): string => t("voice.local.progress", sizesSoFar(received, whole));

export const useLocalVoice = (): LocalVoice | null => useVoiceOnThisComputer().value;

const NO_MODELS: readonly ModelOnThisComputer[] = [];

export const useModelsOnThisComputer = (): readonly ModelOnThisComputer[] => useLocalVoice()?.models ?? NO_MODELS;

export const removeLocalVoice = (): Promise<void> => changeVoiceFiles("remove");
export const downloadModel = (id: string): Promise<void> => changeVoiceFiles("prepare", id);
export const cancelDownload = (id: string): Promise<void> => changeVoiceFiles("cancel", id);
export const removeModel = (id: string): Promise<void> => changeVoiceFiles("remove", id);

export function useOwnAgents(wanted: boolean): { own: OwnAgents | null; readAgain(): void } {
  const { value, failed, askAgain } = useAgentsOfThePerson(wanted);
  return { own: value ?? (failed ? { trouble: "network" } : null), readAgain: () => void askAgain() };
}

export const takeCallsWith = (choice: AgentChoice): Promise<ElevenLabsAgentState> => changeAgentInUse("PUT", "agent", choice);
export const stopTakingCalls = (): Promise<ElevenLabsAgentState> => changeAgentInUse("DELETE", "agent");
export const removeTakoAgent = (): Promise<ElevenLabsAgentState> => changeAgentInUse("DELETE", "tako-agent");

export const choiceOf = (agent: NonNullable<ElevenLabsAgentState["agent"]>): AgentChoice =>
  agent.whose === "own" ? { whose: "own", id: agent.id } : { whose: "tako" };

const isGone = ({ check }: ElevenLabsAgentState): boolean => check?.ok === false && check.reason === "gone";

export const agentTakingCalls = (state: ElevenLabsAgentState): ElevenLabsAgentState["agent"] => (isGone(state) ? null : state.agent);

export async function takeCallsWithChosenAgent(): Promise<ElevenLabsAgentState> {
  const { agent } = await agentInUseNow();
  return takeCallsWith(agent ? choiceOf(agent) : { whose: "tako" });
}

export const speedLabel = (speed: number | "slower" | "normal" | "faster"): string =>
  typeof speed === "number" ? `${speed.toFixed(speed * 100 % 10 === 0 ? 1 : 2)}x` : t(`voice.speed.${speed}`);

export const speaks = (voice: Voice, language: string): boolean =>
  language === "auto" || !voice.languages || voice.languages.some((code) => code === language || code === language.split("-")[0]);

