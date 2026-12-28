import { keyEntry, savedState } from "@/components/organisms/keys/key-catalog";
import type { ConfigStatus } from "@/state/store";
import { desktopCapabilitiesNow } from "./desktop";
import { fishSpeech, type SpeechBridge } from "./fish-speech";
import type { VoiceBridge } from "./voice-input/bridge";
import { phoneVoice, webRecognition } from "./voice-input/device";
import { createWebSpeech } from "./voice-input/web-speech";

export function phoneListener(): VoiceBridge | null {
  return phoneVoice()?.speech ?? null;
}

let webListener: VoiceBridge | null = null;

/** Electron's Web Speech needs Google keys it does not ship, and Firefox has none. */
export function browserListener(): VoiceBridge | null {
  if (typeof window === "undefined" || window.takoDesktop || phoneVoice() || !webRecognition()) return null;
  return (webListener ??= createWebSpeech());
}

export function speechBridge(): SpeechBridge | VoiceBridge | Window["takoDesktop"] {
  const phone = phoneListener();
  if (phone) return phone;
  const browser = browserListener();
  if (browser) return browser;
  return desktopCapabilitiesNow().dictation.engine === "fish-audio" ? fishSpeech : globalThis.window?.takoDesktop;
}

export function serverListeningReady(config: ConfigStatus | null | undefined): boolean {
  return savedState(keyEntry("fishAudio"), config).configured || config?.tts?.listen?.ready === true;
}

export function listensHere(capabilities: DesktopCapabilities, config: ConfigStatus | null | undefined): boolean {
  if (phoneListener() || browserListener()) return true;
  return capabilities.dictation.available && (capabilities.dictation.engine !== "fish-audio" || serverListeningReady(config));
}
