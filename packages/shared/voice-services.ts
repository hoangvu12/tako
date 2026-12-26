export const VOICE_SERVICE_IDS = ["deepgram", "gemini", "elevenlabs", "openai", "xai"] as const;
export type VoiceServiceId = (typeof VOICE_SERVICE_IDS)[number];

export const DICTATION_SERVICE_IDS = ["deepgram", "elevenlabs", "openai", "groq", "assemblyai", "sarvam", "soniox", "own-server", "local"] as const;
export type DictationServiceId = (typeof DICTATION_SERVICE_IDS)[number];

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
  languages?: readonly string[];
  sampleUrl?: string;
}

/** What GET /api/config and PATCH /api/voice/settings say about calls and dictation. Never a key. */
export interface VoiceSettings {
  /** null while no service has a key and none was picked. */
  callService: VoiceServiceId | "local" | null;
  dictationService: DictationServiceId | null;
  language: string;
  readTypedReplies: boolean;
  idleMinutes: number;
  ownServerUrl: string;
  ownServerModel: string;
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
  /** Tako made the agent in use before it knew every language or voice model of today; choosing it again makes it anew. */
  outdated?: true;
  /** Whether Tako made an agent that ElevenLabs has not said is gone, used or not: it can be removed. */
  takoAgent: boolean;
  /** Why the change just asked for did not happen. */
  refused?: ElevenLabsAgentRefusal;
}
