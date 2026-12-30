// The speech-to-text services voice input can use besides the device's own recognizer.

export const VOICE_PROVIDER_INFO = {
  local: {
    name: "On this computer",
    models: [],
    key: "none",
  },
  elevenlabs: {
    name: "ElevenLabs",
    models: ["scribe_v3", "scribe_v2"],
    key: "required",
  },
  openai: {
    name: "OpenAI",
    models: ["gpt-transcribe", "gpt-4o-mini-transcribe"],
    key: "required",
  },
  groq: {
    name: "Groq",
    models: ["whisper-large-v3-turbo", "whisper-large-v3"],
    key: "required",
  },
  deepgram: {
    name: "Deepgram",
    models: ["nova-3", "nova-2"],
    key: "required",
  },
  assemblyai: {
    name: "AssemblyAI",
    models: ["universal-3-5-pro", "universal-2"],
    key: "required",
  },
  sarvam: {
    name: "Sarvam AI",
    models: ["saaras:v4", "saaras:v3"],
    key: "required",
  },
  soniox: {
    name: "Soniox",
    models: ["stt-async-v6"],
    key: "required",
  },
  "whisper-cpp": {
    name: "whisper.cpp",
    models: [],
    key: "none",
  },
  "openai-compatible": {
    name: "OpenAI-compatible",
    models: ["whisper-1"],
    key: "optional",
  },
};

export function isVoiceProvider(value) {
  return typeof value === "string" && Object.hasOwn(VOICE_PROVIDER_INFO, value);
}

/** The model a request uses: the chosen one when it is set, else the service's first. */
export function voiceProviderModel(provider, chosen) {
  const picked = typeof chosen === "string" ? chosen.trim() : "";
  return picked || VOICE_PROVIDER_INFO[provider]?.models[0] || "";
}
