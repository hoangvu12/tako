export const API_KEYS_TO_SEAL_MESSAGE = "duskbot:api-keys-to-seal";
export const API_KEYS_SEALED_MESSAGE = "duskbot:api-keys-sealed";

const SETTING_BY_CREDENTIAL = {
  xaiApiKey: "xai.key",
  ttsKey: "tts.key",
  fishAudioKey: "tts.fishKey",
  geminiTtsKey: "tts.geminiKey",
  deepgramKey: "tts.deepgramKey",
  cartesiaKey: "tts.cartesiaKey",
  assemblyAiKey: "tts.assemblyAiKey",
  openaiLiveKey: "live.key",
  tregApiKey: "treg.key",
  opencodeGoApiKey: "opencodeGo.apiKey",
};

/** The API keys an earlier version kept in credentials.bin, for the server to seal; null when there are none. */
export function apiKeysToSeal(credentials) {
  const keys = Object.fromEntries(Object.entries(SETTING_BY_CREDENTIAL).flatMap(([name, setting]) => (credentials?.[name] ? [[setting, credentials[name]]] : [])));
  return Object.keys(keys).length ? { type: API_KEYS_TO_SEAL_MESSAGE, keys } : null;
}

export const withoutApiKeys = (credentials) => Object.fromEntries(Object.entries(credentials).filter(([name]) => !Object.hasOwn(SETTING_BY_CREDENTIAL, name)));

export const apiKeyPatch = (name, value) => {
  if (!Object.hasOwn(SETTING_BY_CREDENTIAL, name)) throw new Error("Unsupported credential");
  const [section, field] = SETTING_BY_CREDENTIAL[name].split(".");
  return { [section]: { [field]: value } };
};
