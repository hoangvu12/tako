import type { DictationServiceId } from "./voice-services.ts";

export const COPYING_MODEL_IDS = ["neutts", "pokka-mini", "pokka", "reverb"] as const;
export type CopyingModelId = (typeof COPYING_MODEL_IDS)[number];
export const isACopyingModel = (id: string | undefined): id is CopyingModelId => COPYING_MODEL_IDS.some((one) => one === id);

export const RUNS_ON_PICKS = ["automatic", "gpu", "cpu"] as const;
export type RunsOnPick = (typeof RUNS_ON_PICKS)[number];
export type GpuFailure = "did-not-start" | "stopped-while-speaking";

/** `gpu` is the card's name, empty when it failed before it could be named. Absent while it is not known: before the model is downloaded and its program has started once. */
export type RunsOn =
  | { choice: "none"; why: "model-has-no-gpu-version" | "no-usable-gpu" }
  | { choice: "open"; picked: RunsOnPick; now: "gpu" | "cpu"; gpu: string; gpuFailed?: GpuFailure };

/** The person picked the GPU for a voice model and it failed, so the CPU speaks: told once until Tako restarts or the pick changes. */
export interface VoiceGpuFailed {
  kind: "voice-gpu-failed";
  model: CopyingModelId;
  name: string;
  how: GpuFailure;
}

export interface OwnVoice {
  id: string;
  name: string;
  madeWith: CopyingModelId;
  /** Another one once the voice is made again under the same id. */
  madeAt: number;
  /** Only `madeWith` where the recording was not kept. */
  worksWith: readonly CopyingModelId[];
  recording: { name: string; seconds: number } | null;
  usedBy: readonly { botId: string; name: string }[];
}

/** The `code` of a refused play button. "own-voice-away": a computer that may have the voice is off or gives no answer. "own-voice-gone": every computer answered that it has none. */
export type OwnVoiceMissing = "own-voice-away" | "own-voice-gone";

/** A voice made on another computer that a bot here should speak with. `canSpeak`: the model calls speak with can use it. */
export type OwnVoiceFromElsewhere = { id: string; name: string; canSpeak: boolean } | { id: string; missing: OwnVoiceMissing };

/** Seconds into the recording. */
export interface Part { from: number; to: number }

export interface Recording {
  name: string;
  seconds: number;
  /** How loud it is from start to end, each from 0 to 1. */
  bars: readonly number[];
  /** The person read a sentence Tako showed. */
  read: boolean;
  noisy: boolean;
}

export type DictationForWork =
  | { state: "not-needed" }
  | { state: "none-picked" }
  | { state: "online"; from: DictationServiceId; name: string }
  | { state: "here"; name: string; bytesLeft: number };

export type WorkStep = "finding-the-best-part" | "writing-down" | "making" | "comparing";

export interface Missing {
  bytes: number;
  parts: readonly { what: "model" | "voice-maker" | "voice-copying" | "best-copy-finder" | "dictation" | "hearing-on-calls"; name: string; bytes: number }[];
}

export interface ModelForWork {
  id: CopyingModelId;
  name: string;
  dictation: DictationForWork;
  missing: Missing;
  /** The model calls speak with today, when it can't copy voices. */
  insteadOf?: string;
  /** The recording's language, where this model can't copy a voice in it. */
  cannotCopyTheLanguage?: string;
}

export interface DictationThatKnowsIt { from: DictationServiceId; model?: string; name: string; bytesLeft: number }

export type WorkState =
  | { phase: "waiting-for-recording"; sentence: string; language: string }
  | { phase: "opening" }
  | { phase: "refused"; why: "cannot-open" | "no-sound" | "too-long" }
  | { phase: "refused"; why: "too-little-speech"; seconds: number; needs: number }
  | { phase: "waiting-for-yes" }
  | { phase: "downloading"; received: number; bytes: number }
  | { phase: "working"; step: WorkStep; done: number }
  | { phase: "asks-dictation"; language: string; now: string; offers: readonly DictationThatKnowsIt[] }
  | { phase: "ready"; voice: OwnVoice; part: Part; words: string | null; otherParts: readonly Part[] }
  | { phase: "failed"; why: "dictation"; offers: readonly DictationThatKnowsIt[] }
  | { phase: "failed"; why: "model" | "offline" | "no-space" | "recording-gone" };

/** One recording on its way to a voice. */
export interface OwnVoiceWork {
  id: string;
  recording: Recording | null;
  name: string;
  model: CopyingModelId;
  models: readonly ModelForWork[];
  askedBy: { botId: string; threadId: string } | null;
  forBot: { botId: string; name: string } | null;
  /** Made from the kept recording of a voice that was there already. */
  openedAgain?: true;
  state: WorkState;
}

export type OwnVoiceEnd =
  | { as: "made"; name: string; voice: string; madeWith: CopyingModelId }
  | { as: "failed"; name: string; why: Extract<WorkState, { phase: "failed" }>["why"] }
  | { as: "cancelled"; name: string };

/** What a bot put in the chat: a recording on its way to a voice, or a voice to hear and use. */
export type OwnVoiceCard =
  | { show: "work"; work: string; making?: string; ended?: OwnVoiceEnd }
  | { show: "result"; voice: string; name: string; forBot: { botId: string; name: string }; used?: { before?: string; undone?: true } };

export interface OwnVoicesAndWorks { voices: readonly OwnVoice[]; works: readonly OwnVoiceWork[] }
