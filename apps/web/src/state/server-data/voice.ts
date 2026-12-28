import { useRef, useSyncExternalStore } from "react";

import { THIS_DEVICE } from "@/lib/device-facts";
import type { ConfigStatus } from "@/state/config-status";
import type { ChangedPreset, PartsChange, PresetParts, VoiceParts, VoicePresets, WirePreset } from "../../../../../packages/shared/voice-presets";
import type { ElevenLabsAgent, ElevenLabsAgentRefusal, ElevenLabsAgentState, KeyVerdict, LocalModelState, ModelUse, SpeedChoice, Voice, VoiceModels, VoiceServiceStatus, VoiceSettings } from "../../../../../packages/shared/voice-services";
import type { VoicesInUse } from "../../../../../packages/shared/wire";
import { snapshotArrays } from "../api";
import { useStore } from "../store";
import { sendTo } from "./changes";
import type { Due, Read } from "./read";
import { useRead, type Shown } from "./use-read";

const WHEN_SETTINGS_ARE_SAVED: Due = { on: ["config"] };

const ofThisServer = <Answer>(path: string, answer: Read<Answer>["answer"], more: Pick<Read<Answer>, "workedOutFrom" | "whileRunning"> = {}): Read<Answer> =>
  ({ path, due: WHEN_SETTINGS_ARE_SAVED, answer, alwaysOfThisServer: true, ...more });

const now = <Answer>(path: string): Promise<Answer> => sendTo<Answer>(THIS_DEVICE, { path, method: "GET" });

let savesSeen = 0;
const shownNow = new Set<() => void>();
const followSaves = (tell: () => void) => {
  shownNow.add(tell);
  return () => { shownNow.delete(tell); };
};

export function askVoiceAgain(): void {
  savesSeen += 1;
  for (const tell of shownNow) tell();
}

function useVoiceRead<Answer>(read: Read<Answer> | null): Shown<Answer> {
  const saves = useSyncExternalStore(followSaves, () => savesSeen, () => 0);
  return useRead(read && { ...read, workedOutFrom: JSON.stringify([read.workedOutFrom, saves]) });
}

async function saved<Reply>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: object): Promise<Reply> {
  try {
    return await sendTo<Reply>(THIS_DEVICE, { path, method, ...(body ? { body } : {}) });
  } finally {
    askVoiceAgain();
  }
}

interface ServiceList { services: VoiceServiceStatus[] }
const SERVICES = ofThisServer<ServiceList>("/api/voice/services", (body) => snapshotArrays(body as ServiceList, "services"));
export const useVoiceServiceList = (): Shown<ServiceList> => useVoiceRead(SERVICES);

const modelsPath = (service: string, use: ModelUse | "voice") => `/api/voice/services/${service}/models/${use}`;
export const useServiceModels = (service: string | null, use: ModelUse): Shown<VoiceModels> => useVoiceRead(service === null ? null : ofThisServer(modelsPath(service, use), (body) => body as VoiceModels));
export const serviceModelsNow = (service: string, use: ModelUse | "voice"): Promise<VoiceModels> => now(modelsPath(service, use));

interface VoicesOfAService { voices: readonly Voice[] }
export const useServiceVoiceList = (service: string | null): Shown<VoicesOfAService> =>
  useVoiceRead(service ? ofThisServer(`/api/voice/services/${service}/voices`, (body) => snapshotArrays(body as { voices: Voice[] }, "voices")) : null);

export const useVoicesOfThePresetInUse = (list: string | null): Shown<{ inUse: VoicesInUse | null }> =>
  useVoiceRead(list ? ofThisServer("/api/voice/presets/in-use/voices", (body) => body as { inUse: VoicesInUse | null }, { workedOutFrom: list }) : null);

export interface ModelOnThisComputer {
  id: string;
  pickedAs: string;
  name: string;
  part: "hear" | "speak";
  languages: readonly string[];
  bytes: number;
  bytesLeft: number;
  state: LocalModelState;
  runsHere: boolean;
  runsOn: readonly { path: string; bytes: number; bytesLeft: number }[];
}

export interface LocalVoice {
  available: boolean;
  size: number;
  model: { phase: "missing" | "ready" } | { phase: "downloading" | "unfinished" | "failed"; received: number; total: number };
  models: readonly ModelOnThisComputer[];
  program: { bytes: number };
  speeds: SpeedChoice;
  voices: readonly Voice[];
  defaultVoice: string;
}

const LOCAL_PATH = "/api/voice/local";
const somethingDownloads = ({ model, models }: LocalVoice): boolean => model.phase === "downloading" || models.some(({ state }) => state.phase === "downloading");
const LOCAL = ofThisServer<LocalVoice>(LOCAL_PATH, (body) => snapshotArrays(body as LocalVoice, "models", "voices"), { whileRunning: { isRunning: somethingDownloads, askEveryMs: 700 } });

export const useVoiceOnThisComputer = (): Shown<LocalVoice> => useVoiceRead(LOCAL);

export async function changeVoiceFiles(act: "prepare" | "cancel" | "remove", model?: string): Promise<void> {
  if (act === "remove") await saved("DELETE", model === undefined ? LOCAL_PATH : `${LOCAL_PATH}?model=${encodeURIComponent(model)}`);
  else await saved("POST", `${LOCAL_PATH}/${act}`, model === undefined ? {} : { model });
}

export type AgentChoice = { whose: "tako" } | { whose: "own"; id: string };
export type OwnAgents = { agents: readonly ElevenLabsAgent[] } | { trouble: Exclude<ElevenLabsAgentRefusal["reason"], "not-ready"> };

const AGENT = "/api/voice/elevenlabs/agent";
export const useAgentInUse = (isWanted: boolean): Shown<ElevenLabsAgentState> => useVoiceRead(isWanted ? ofThisServer(AGENT, (body) => body as ElevenLabsAgentState) : null);
export const useAgentsOfThePerson = (isWanted: boolean): Shown<OwnAgents> => useVoiceRead(isWanted ? ofThisServer(`${AGENT}s`, (body) => body as OwnAgents) : null);
export const agentInUseNow = (): Promise<ElevenLabsAgentState> => now(AGENT);
export const changeAgentInUse = (method: "PUT" | "DELETE", what: "agent" | "tako-agent", choice?: AgentChoice): Promise<ElevenLabsAgentState> =>
  saved(method, `/api/voice/elevenlabs/${what}`, choice);

export const saveVoiceChoices = (patch: object): Promise<VoiceSettings> =>
  saved<{ voice: VoiceSettings }>("PATCH", "/api/voice/settings", patch).then(({ voice }) => voice);

export const checkKeyOf = (service: string, sealed: object | null): Promise<KeyVerdict> =>
  sendTo(THIS_DEVICE, { path: `/api/voice/services/${service}/check`, method: "POST", body: sealed ? { sealed } : {} });

export const settingsAsSavedNow = (): Promise<ConfigStatus> => now("/api/config");

const PRESETS_PATH = "/api/voice/presets";
function useWhatPresetsAreWorkedOutFrom(): string | null {
  const voice = useStore().state.config?.voice, { value: here, failed } = useVoiceOnThisComputer();
  if (!here) return failed ? JSON.stringify([voice]) : null;
  return JSON.stringify([voice, here.model.phase, here.models.map(({ id, state, runsOn }) => [id, state.phase, runsOn.every(({ bytesLeft }) => bytesLeft === 0)])]);
}

export function useSavedPresets(): Shown<VoicePresets> {
  const workedOutFrom = useWhatPresetsAreWorkedOutFrom();
  return useVoiceRead(workedOutFrom === null ? null : ofThisServer(PRESETS_PATH, (body) => snapshotArrays(body as VoicePresets, "builtIn", "own"), { workedOutFrom }));
}

export function useOfferedParts(): Shown<VoiceParts> {
  const workedOutFrom = useWhatPresetsAreWorkedOutFrom();
  return useVoiceRead(workedOutFrom === null ? null : ofThisServer("/api/voice/parts", (body) => snapshotArrays(body as VoiceParts, "thinks", "hears", "speaks"), { workedOutFrom }));
}

export function useVoiceReadsThatFailed(): { nothingToShow: boolean; askAgain(): void } {
  const notShown = [useVoiceServiceList(), useVoiceOnThisComputer(), useSavedPresets(), useOfferedParts()].filter(({ value, failed }) => !value && failed);
  return { nothingToShow: notShown.length > 0, askAgain: () => { for (const read of notShown) void read.askAgain(); } };
}

const preset = (id: string) => `${PRESETS_PATH}/${encodeURIComponent(id)}`;
export const takeCallsWithPreset = (id: string | null): Promise<VoicePresets> => saved("PUT", `${PRESETS_PATH}/in-use`, { id });
export const renamePreset = (id: string, name: string): Promise<WirePreset> => saved("PATCH", preset(id), { name });
export const removePreset = (id: string): Promise<VoicePresets> => saved("DELETE", preset(id));
export const changePartsOfPreset = <Answer = ChangedPreset>(id: string, parts: PartsChange): Promise<Answer> => saved("PATCH", preset(id), { parts });
export const addPreset = (name: string, parts: PresetParts): Promise<WirePreset> => saved("POST", PRESETS_PATH, { name, parts });

export interface ReadAloudVoice { id: string; label: string; description?: string; standsInFor?: readonly string[] }
interface ReadAloudVoices { voices?: ReadAloudVoice[]; error?: string }

export function useReadAloudVoices(provider: string, asked: string | null): { voices: ReadAloudVoice[]; error: string | null; whyFailed: Error | null; isAsking: boolean } {
  const { value, failed, whyFailed, isNewest } = useVoiceRead<ReadAloudVoices>(asked === null ? null : {
    ...ofThisServer(`/api/tts/voices${asked && `?${asked}`}`, (body) => body as ReadAloudVoices, { workedOutFrom: provider }),
    ...(asked ? { neverRemembered: true as const } : {}),
  });
  const held = useRef<{ provider: string; voices: ReadAloudVoice[] }>({ provider, voices: [] });
  if (held.current.provider !== provider || asked === null || failed) held.current = { provider, voices: [] };
  else if (value) held.current = { provider, voices: value.voices ?? [] };
  return { voices: held.current.voices, error: value?.error ?? null, whyFailed: failed ? whyFailed : null, isAsking: asked !== null && !failed && !isNewest };
}

export const addPublicVoice = (voice: { publicOwnerId: string; voiceId: string; name: string }): Promise<{ voiceId: string }> => saved("POST", "/api/tts/voices/add", voice);
