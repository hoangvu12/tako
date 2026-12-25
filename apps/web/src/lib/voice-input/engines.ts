import { VOICE_PROVIDER_INFO, type VoiceProvider } from "../../../../desktop/voice-catalog.mjs";
import type { VoicePrefs } from "./prefs";

export type { VoiceProvider };

export type SystemEngine = "apple-speech" | "windows-speech" | "phone-native" | "web-speech" | "fish-audio";

export type VoiceDevice =
  | { kind: "desktop"; os: "mac" | "windows" | "linux"; system: SystemEngine | null; providers: boolean; ownServer?: boolean }
  | { kind: "phone"; os: "ios" | "android"; system: "phone-native" | null; providers: boolean }
  | { kind: "browser"; system: "web-speech" | null; providers: false };

export type ResolvedEngine =
  | { kind: "system"; engine: SystemEngine; fellBack?: "not-set-up" | "not-here" }
  | { kind: "provider"; provider: VoiceProvider }
  | { kind: "none"; reason: "no-recognizer" };

export type KeyState = Partial<Record<VoiceProvider, boolean>>;

export function providerRunsOn(provider: VoiceProvider, device: VoiceDevice): boolean {
  if (!device.providers) return false;
  const info = VOICE_PROVIDER_INFO[provider];
  if (info.ownServer && (device.kind !== "desktop" || device.ownServer === false)) return false;
  return !info.desktopOnly || device.kind === "desktop";
}

export function providerReady(provider: VoiceProvider, prefs: VoicePrefs, keys: KeyState): boolean {
  if (provider === "whisper-cpp") return Boolean(prefs.whisperCpp.binary.trim() && prefs.whisperCpp.model.trim());
  if (provider === "openai-compatible") return Boolean(prefs.compatBaseUrl.trim());
  if (VOICE_PROVIDER_INFO[provider].key === "none") return true;
  return keys[provider] === true;
}

export function resolveEngine(prefs: VoicePrefs, device: VoiceDevice, keys: KeyState, serverListens = false): ResolvedEngine {
  const own = device.system && (device.system !== "fish-audio" || serverListens) ? device.system : null;
  const server = serverListens && device.kind !== "phone" ? "fish-audio" : null;
  const system = (fellBack?: "not-set-up" | "not-here"): ResolvedEngine => {
    const engine = own ?? server;
    return engine ? { kind: "system", engine, ...(fellBack ? { fellBack } : {}) } : { kind: "none", reason: "no-recognizer" };
  };
  if (prefs.engine === "system") return system();
  const provider = prefs.engine;
  if (!providerRunsOn(provider, device)) return system("not-here");
  if (!providerReady(provider, prefs, keys)) return system("not-set-up");
  return { kind: "provider", provider };
}

export function systemEngineWhere(device: VoiceDevice): "mac" | "windows" | "linux" | "iphone" | "android" | "browser" {
  if (device.kind === "desktop") return device.os;
  if (device.kind === "phone") return device.os === "ios" ? "iphone" : "android";
  return "browser";
}

/** Whether this engine runs on the device itself, so the first-run sheet can say so. */
export function isSystemEngine(engine: ResolvedEngine): engine is Extract<ResolvedEngine, { kind: "system" }> {
  return engine.kind === "system";
}
