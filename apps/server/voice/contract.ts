import type { KeyedService, PresetNeed, SpeakingId } from "../../../packages/shared/voice-presets.ts";
import type { KeyVerdict, ModelUse, PauseStep, RefusedModel, Speed, SpeedChoice, Voice, VoiceModel, VoiceServiceId } from "../../../packages/shared/voice-services.ts";
import type { VoiceListId } from "../../../packages/shared/wire.ts";
import type { FailedThinker } from "../../../packages/shared/live-call-wire.ts";
import type { CallTool } from "./look-ups/contract.ts";
import type { TypedInChat } from "./typed-in-chat.ts";
import type { Wishes } from "./wishes.ts";

export type { KeyVerdict, PauseStep, Speed, SpeedChoice, Voice, VoiceServiceId };

export type Picks = Readonly<Partial<Record<ModelUse, string>>>;

export interface ListedModel extends VoiceModel {
  languages?: readonly string[];
  /** Only a model that speaks; left out where it takes no speed. */
  speeds?: SpeedChoice;
}

export interface ModelShelf {
  readonly recommended: ListedModel;
  read(key: string, signal: AbortSignal): Promise<readonly ListedModel[]>;
  lastReadOrAsIs(id: string, key: string): ListedModel | undefined;
}

interface NamedByItsService {
  readonly id: VoiceServiceId;
  /** Where its voices are not the service's own list for calls. */
  readonly voiceList?: VoiceListId;
}

/** A call of separate parts that speaks with a voice on this computer. */
interface SpeakingOnThisComputer {
  readonly id: Extract<SpeakingId, "local">;
  readonly voiceList: VoiceListId;
}

export type KeyedCallService = WhatACallServiceDoes & NamedByItsService;
/** A service that holds a spoken conversation. One adapter per service; nothing outside it knows the service's messages. */
export type CallService = KeyedCallService | (WhatACallServiceDoes & SpeakingOnThisComputer);

interface WhatACallServiceDoes {
  /** What speaks for "", where that is not the first of its voices; null: the voice set in the person's agent. */
  readonly usualVoice?: string | null;
  /** A voice or speed picked during a call is heard in that call. */
  readonly takesPicksInCall?: true;
  /** "relay": sound passes through the home server. "direct": the page sends it to the service itself. */
  readonly sound: "relay" | "direct";
  /** "exact": reads the given line word for word. "own-words": is told what to report and phrases it. */
  readonly saysResults: "exact" | "own-words";
  readonly outputRate: 16000 | 24000;
  /** Whether a voice that chooses to say nothing reports it as a `silence`. */
  readonly tellsSilence: boolean;
  readonly models: Readonly<Partial<Record<Exclude<ModelUse, "hearing">, ModelShelf>>>;
  acts(picks: Picks): { pause: boolean; words: boolean };
  languages(): readonly string[] | "auto";
  speeds(choice: { language: string; voice: string }): SpeedChoice;
  voices(key: string, signal: AbortSignal): Promise<readonly Voice[]>;
  checkKey(key: string, signal: AbortSignal): Promise<KeyVerdict>;
  /** Resolves once the service takes sound. A refusal rejects with a `CallRefused`. */
  open(input: OpenCall, on: (event: ServiceEvent) => void, signal: AbortSignal): Promise<CallLine>;
}

export interface OpenCall {
  key: string;
  /** "" is the service's own first choice. */
  voice: string;
  speed: Speed;
  /** "auto" or a language code. */
  language: string;
  /** Codes of the languages the person probably speaks, the likeliest first; for "auto". */
  likely: readonly string[];
  instructions: string;
  lookUps: readonly CallTool[];
  history: ReadonlyArray<{ who: "person" | "bot"; text: string }>;
  picks: Picks;
  pause: PauseStep;
  words: readonly string[];
  personWroteWords?: boolean;
  /** The page's connection offer; "direct" only. */
  offer?: string;
}

/** One open call. Everything here is safe to call after the line closed. */
export interface CallLine {
  /** The answer to the page's offer; "direct" only. */
  readonly answer?: string;
  /** The microphone: 16-bit mono at 16 kHz; "relay" only. */
  sound(pcm: Uint8Array): void;
  /** The job is with the bot: the voice goes on talking. */
  took(jobId: string, to: "new-work" | "running-work"): void;
  answerCalled(id: string, text: string, then: "speak" | "stay-silent"): void;
  /** To be heard. A `result` reaches an "own-words" voice as soon as its service can take it, also while the person speaks. */
  say(update: SayUpdate): void;
  readonly takesPictures: readonly string[];
  typedInChat(typed: TypedInChat): void;
  /** For the voice to know, not to say. A result has room kept for it where a service limits what a voice can hold. */
  note(text: string, about?: "result"): void;
  keepTo(wishes: Wishes | null): void;
  /** The person cut this turn off: the page's count of what was played, and the words in it. */
  heard(turnId: string, ms: number, words: string): void;
  change(patch: { voice?: string; speed?: Speed }): void;
  /** Resolves once nothing of the call runs any more. */
  close(): void | Promise<void>;
}

export interface SayUpdate {
  /** Only with a `result`: what `told` names it by. */
  resultId?: string;
  /** A result the voice was asked to tell before and did not. */
  again?: boolean;
  jobId?: string;
  kind: "result" | "question" | "approval" | "line";
  /** The whole message, clamped; for "own-words". */
  full: string;
  /** The short version; for "exact". */
  gist: string;
  when: "at-a-pause" | "now";
  isStillOpen?(): boolean;
  whenAsked?(): void;
}

export type CloseReason = "done" | "refused" | "allowance" | "network" | "expired" | "service";

export type ServiceEvent =
  | { type: "open" }
  | { type: "sound"; turnId: string; pcm: Uint8Array }
  | { type: "person-started" }
  | { type: "person-stopped" }
  /** `text` is the whole turn so far, here and in `voice-words`. `overVoice`: what is new in it was said while the voice could
   * be heard, so it may be the voice's own echo; for a service whose words come long after, or whose `sound` never does. */
  | { type: "person-words"; turnId: string; text: string; final: boolean; overVoice?: boolean }
  | { type: "voice-words"; turnId: string; text: string; final: boolean }
  | { type: "voice-stopped"; turnId: string }
  /** The voice began this turn after it was asked to say these results. */
  | { type: "told"; turnId: string; resultIds: readonly string[] }
  /** The voice was asked to say these results, and that turn passed without a word, or the person began to speak before it (`isInterrupted`). */
  | { type: "untold"; resultIds: readonly string[]; isInterrupted: boolean }
  | { type: "cut-off"; turnId: string; heardMs?: number; heardText?: string }
  | { type: "job"; jobId: string; writtenTask?: string }
  | { type: "look-up"; lookUpId: string; name: string; args: unknown }
  | { type: "wishes"; wishesId: string; wishes: Wishes | null }
  | { type: "silence"; silenceId: string; answersTurn?: string }
  | { type: "hang-up-asked" }
  /** `detail` is for logs only and holds no key, address or spoken words. */
  | { type: "closed"; why: CloseReason; seconds?: number; detail?: string; failedService?: KeyedService; failedThinker?: FailedThinker; need?: PresetNeed; refusedModel?: RefusedModel };

interface RefusedBecause { failedService?: KeyedService; failedThinker?: FailedThinker; need?: PresetNeed }

export class CallRefused extends Error {
  readonly why: Exclude<CloseReason, "done">;
  readonly because: RefusedBecause;
  constructor(why: Exclude<CloseReason, "done">, detail: string, because: RefusedBecause = {}) {
    super(detail);
    this.name = "CallRefused";
    this.why = why;
    this.because = because;
  }
}

export class ModelRefused extends CallRefused {
  readonly model: RefusedModel;
  constructor(service: VoiceServiceId, use: ModelUse, { id, name }: VoiceModel) {
    super("service", `refused the ${use} model ${id}`);
    this.model = { service, use, id, name };
  }
}

/** The service, or the agent picked for it, holds no call in the chosen language. Nothing was opened. */
export class LanguageRefused extends CallRefused {
  readonly language: string;
  constructor(language: string) {
    super("service", `no call in ${language}`);
    this.language = language;
  }
}
