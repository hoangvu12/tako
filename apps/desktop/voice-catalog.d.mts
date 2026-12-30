export type VoiceProvider = "local" | "elevenlabs" | "openai" | "groq" | "deepgram" | "assemblyai" | "sarvam" | "soniox" | "whisper-cpp" | "openai-compatible";

export interface VoiceProviderInfo {
  name: string;
  models: readonly [defaultModel: string, ...others: string[]] | readonly [];
  key: "required" | "optional" | "none";
}

export declare const VOICE_PROVIDER_INFO: Readonly<Record<VoiceProvider, VoiceProviderInfo>>;
export declare function isVoiceProvider(value: unknown): value is VoiceProvider;
export declare function voiceProviderModel(provider: VoiceProvider, chosen?: string): string;
