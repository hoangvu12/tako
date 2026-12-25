import { desktopCapabilitiesNow } from "../desktop";
import type { DeviceSpeaker } from "../device-voice";
import type { SavedName } from "../saved-names";
import type { VoiceBridge } from "./bridge";
import type { SystemEngine, VoiceDevice } from "./engines";

export interface PhoneSecrets {
  get: (key: SavedName) => Promise<string | null>;
  set: (key: SavedName, value: string) => Promise<void>;
  remove: (key: SavedName) => Promise<void>;
}

export interface PhoneVoice {
  os: "ios" | "android";
  speech?: VoiceBridge;
  voice?: DeviceSpeaker;
  secrets: PhoneSecrets;
  /** The app's own preferences, which outlast the web view's storage; absent in a build without them. */
  prefs?: { get: (key: SavedName) => Promise<string | null>; set: (key: SavedName, value: string) => Promise<void> };
  openSettings?(): Promise<void>;
}

let phone: PhoneVoice | null = null;
const phoneListeners = new Set<() => void>();

export function registerPhoneVoice(next: PhoneVoice | null): void {
  phone = next;
  for (const listener of phoneListeners) listener();
}

export function phoneVoice(): PhoneVoice | null {
  return phone;
}

export function onPhoneVoice(listener: () => void): () => void {
  phoneListeners.add(listener);
  return () => {
    phoneListeners.delete(listener);
  };
}

type RecognitionConstructor = new () => SpeechRecognitionLike;
export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export function webRecognition(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const found = (window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor });
  return found.SpeechRecognition ?? found.webkitSpeechRecognition ?? null;
}

const DESKTOP_SYSTEM: Record<string, SystemEngine | undefined> = {
  "apple-speech": "apple-speech",
  "windows-speech": "windows-speech",
  "fish-audio": "fish-audio",
};

export function currentVoiceDevice(): VoiceDevice {
  if (phone) return { kind: "phone", os: phone.os, system: phone.speech ? "phone-native" : null, providers: true };
  const desktop = typeof window === "undefined" ? undefined : window.takoDesktop;
  if (desktop?.platform) {
    const capabilities = desktopCapabilitiesNow();
    const os = desktop.platform === "darwin" ? "mac" : desktop.platform === "win32" ? "windows" : "linux";
    const system = capabilities.dictation.available ? DESKTOP_SYSTEM[capabilities.dictation.engine] ?? null : null;
    return { kind: "desktop", os, system, providers: Boolean(desktop.voiceInput), ownServer: !capabilities.remote };
  }
  // Electron's own Web Speech needs Google keys it does not ship, so only a real browser offers it
  return { kind: "browser", system: webRecognition() ? "web-speech" : null, providers: false };
}
