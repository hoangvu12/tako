export const VOICE_SERVICE_IDS = ["deepgram", "gemini", "elevenlabs", "openai", "xai"] as const;
/** A service that can hold a call. */
export type VoiceServiceId = (typeof VOICE_SERVICE_IDS)[number];

export const DICTATION_SERVICE_IDS = ["deepgram", "elevenlabs", "openai", "groq", "assemblyai", "sarvam", "soniox", "own-server", "local"] as const;
export type DictationServiceId = (typeof DICTATION_SERVICE_IDS)[number];

/** Names of companies are the same in every language; the two that are not a company's have a text of their own on the page. */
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
  /** "auto" or a language code. */
  language: string;
  readTypedReplies: boolean;
  idleMinutes: number;
  /** The person's own speech server, for dictation. */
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
