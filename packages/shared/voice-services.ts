import type { Hears } from "./voice-presets.ts";
import type { VoiceListId } from "./wire.ts";

export const VOICE_SERVICE_IDS = ["deepgram", "gemini", "elevenlabs", "openai", "xai"] as const;
export type VoiceServiceId = (typeof VOICE_SERVICE_IDS)[number];

export const DICTATION_SERVICE_IDS = ["deepgram", "elevenlabs", "openai", "groq", "assemblyai", "sarvam", "soniox", "own-server", "local"] as const;
export type DictationServiceId = (typeof DICTATION_SERVICE_IDS)[number];

export type LocalModelState =
  | { phase: "missing" }
  /** "unfinished": Tako closed half-way. A dropped line is "failed" with `offline`. Cancel deletes what arrived, so that is "missing". */
  | { phase: "downloading" | "unfinished"; received: number }
  | { phase: "failed"; received: number; offline: boolean }
  | { phase: "ready" };

export const VOICE_COMPANIES: Readonly<Record<Exclude<VoiceServiceId | DictationServiceId, "own-server" | "local">, { name: string; keyUrl: string }>> = {
  deepgram: { name: "Deepgram", keyUrl: "https://console.deepgram.com/" },
  gemini: { name: "Google Gemini", keyUrl: "https://aistudio.google.com/api-keys" },
  elevenlabs: { name: "ElevenLabs", keyUrl: "https://elevenlabs.io/app/settings/api-keys" },
  openai: { name: "OpenAI", keyUrl: "https://platform.openai.com/api-keys" },
  xai: { name: "Grok (xAI)", keyUrl: "https://console.x.ai" },
  groq: { name: "Groq", keyUrl: "https://console.groq.com/keys" },
  assemblyai: { name: "AssemblyAI", keyUrl: "https://www.assemblyai.com/app/api-keys" },
  sarvam: { name: "Sarvam AI", keyUrl: "https://dashboard.sarvam.ai/key-management" },
  soniox: { name: "Soniox", keyUrl: "https://console.soniox.com/" },
};

export type SpeedChoice =
  | { kind: "range"; min: number; max: number; step: number }
  | { kind: "stops"; stops: readonly number[] }
  /** Slower, Normal, Faster: asked for in the instructions. */
  | { kind: "words" };

export type Speed = number | "slower" | "normal" | "faster";

export interface Voice {
  id: string;
  name: string;
  line?: string;
  /** Where it has no `sampleUrl`: POST /api/voice/samples has it say one sentence. */
  canSaySample?: true;
  languages?: readonly string[];
  sampleUrl?: string;
  /** Where this voice takes other speeds than the rest of its list. */
  speeds?: SpeedChoice;
}

/** "answering": talks with the person on a call. "voice": speaks for it, where the service keeps the two apart. "hearing": writes down a dictation. */
export const MODEL_USES = ["answering", "voice", "hearing"] as const;
export type ModelUse = (typeof MODEL_USES)[number];
/** The uses whose pick is saved per service; what dictation hears with is saved as `dictationHears`. */
export const SAVED_MODEL_USES = ["answering", "voice"] as const satisfies readonly ModelUse[];
export type SavedModelUse = (typeof SAVED_MODEL_USES)[number];

/** The model picked for each use of each service; one that is absent is the recommended one. */
export type ModelChoices = Partial<Record<VoiceServiceId, Partial<Record<SavedModelUse, string>>>>;

export interface VoiceModel {
  id: string;
  name: string;
  /** Only where the service bills its models in groups. */
  price?: { group: string; usdPerMinute: number };
}

/** The answer to GET /api/voice/services/:id/models/:use. */
export type VoiceModels =
  | {
    /** The recommended one first. When `trouble` is there, only the recommended one and the picked one. */
    models: readonly VoiceModel[];
    recommended: string;
    /** What the person picked; null while they go with the recommended one. */
    picked: string | null;
    /** What the next call or dictation uses. */
    inUse: string;
    /** The picked model is no longer in the service's list, so the recommended one is used until the person picks again. */
    dropped?: true;
    /** Why the service's own list could not be read; the picked model stays in use. */
    trouble?: "key" | "network" | "service";
  }
  /** Calls go to an ElevenLabs agent of the person's own, and its models are set there. */
  | { setInAgent: ElevenLabsAgent };

/** A model its service would not start with. The pick stays saved; `{ models: { [service]: { [use]: null } } }` goes back to the recommended one. */
export interface RefusedModel {
  service: VoiceServiceId;
  use: ModelUse;
  id: string;
  name: string;
}

/** How long a call waits before it answers a person who paused. */
export const PAUSE_STEPS = ["patient", "normal", "eager"] as const;
export type PauseStep = (typeof PAUSE_STEPS)[number];

export const MOST_WORDS_TO_KNOW = 100;
export const LONGEST_WORD_TO_KNOW = 50;

/** What GET /api/config and PATCH /api/voice/settings say about calls and dictation. Never a key. */
export interface VoiceSettings {
  /** null while no service has a key and none was picked. */
  callService: VoiceServiceId | "local" | null;
  /** What the voices and speeds of calls come from; null while the page itself speaks or nothing is set up. */
  speaks: { list: VoiceListId; speeds: SpeedChoice; hasKey: boolean } | null;
  /** Dictation's own pick; null while it follows what hears on calls. */
  dictationHears: Hears | null;
  /** The service dictation hears through now; null when it has no pick and calls have no hearing part to follow. */
  dictationThrough: DictationServiceId | null;
  language: string;
  readTypedReplies: boolean;
  idleMinutes: number;
  models: ModelChoices;
  pause: PauseStep;
  /** Names and words to hear right, the most important first. */
  words: readonly string[];
  ownServerUrl: string;
  ownServerModel: string;
  /** The id of the ElevenLabs agent that holds calls. */
  elevenLabsAgent: string | null;
}

/** One service as GET /api/voice/services lists it. */
export interface VoiceServiceStatus {
  id: VoiceServiceId | DictationServiceId;
  calls: boolean;
  dictation: boolean;
  /** Whether a key is saved; the services that need none say true. */
  configured: boolean;
  last4?: string;
  speeds?: SpeedChoice;
  languages?: readonly string[] | "auto";
  /** The uses a model can be picked for. */
  models: readonly ModelUse[];
  /** Where the settings for every service act with this one, as it is set up now. */
  acts: { pause: boolean; wordsInCalls: boolean; wordsInDictation: boolean };
}

export type KeyVerdict =
  | { ok: true }
  | { ok: false; reason: "refused" | "no-access" | "allowance" | "unreachable" | "unexpected"; status?: number };

/** What one of the person's own ElevenLabs agents still lacks before it can take calls. */
export type ElevenLabsAgentNeed =
  /** Anyone who knows its id can talk to it, at the person's cost. */
  | "private"
  /** Calls may not set the voice. */
  | "voice"
  /** Calls may not set the instructions. */
  | "instructions"
  /** It has no client tool named "delegate" that waits for an answer. */
  | "job-tool"
  /** It is set to telephone sound (u-law). */
  | "sound";

export type ElevenLabsAgentCheck = { ok: true } | ElevenLabsAgentRefusal;
export type ElevenLabsAgentRefusal =
  | { ok: false; reason: "not-ready"; needs: readonly ElevenLabsAgentNeed[] }
  | { ok: false; reason: "gone" | "key" | "no-access" | "allowance" | "network" | "service" };

export interface ElevenLabsAgent { id: string; name: string }

/** What GET, PUT and DELETE /api/voice/elevenlabs/agent answer. */
export interface ElevenLabsAgentState {
  /** The agent calls go to; null while calls through ElevenLabs are off. */
  agent: (ElevenLabsAgent & { whose: "tako" | "own" }) | null;
  /** Whether that agent can take a call now. */
  check?: ElevenLabsAgentCheck;
  /** Tako made the agent in use before it knew every language of today; choosing it again makes it anew. */
  outdated?: true;
  /** Whether Tako made an agent that ElevenLabs has not said is gone, used or not: it can be removed. */
  takoAgent: boolean;
  /** Why the change just asked for did not happen. */
  refused?: ElevenLabsAgentRefusal;
}
