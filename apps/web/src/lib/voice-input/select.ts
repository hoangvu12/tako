// The bridge that speaks for the engine a device listens through.
import { fishSpeech } from "../fish-speech";
import type { VoiceBridge } from "./bridge";
import { phoneVoice } from "./device";
import type { ResolvedEngine } from "./engines";
import { createWebSpeech } from "./web-speech";

let webSpeech: VoiceBridge | null = null;

export function voiceBridgeFor(engine: ResolvedEngine): VoiceBridge | null {
  if (engine.kind === "none") return null;
  switch (engine.engine) {
    case "apple-speech":
    case "windows-speech":
      return (globalThis.window?.takoDesktop as VoiceBridge | undefined) ?? null;
    case "fish-audio":
      return fishSpeech;
    case "phone-native":
      return phoneVoice()?.speech ?? null;
    case "web-speech":
      return (webSpeech ??= createWebSpeech());
  }
}
