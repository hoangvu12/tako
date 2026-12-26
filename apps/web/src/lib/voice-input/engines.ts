// Which of the device's own recognizers hears the person. Pure, so the choice is testable without a microphone.

/** The device's own recognizers. `fish-audio` is the page recording clips that the bot's server turns into text with
 * whichever listening key is connected (Fish Audio, OpenAI, Groq, Deepgram and others): Linux's stand-in, and the
 * fallback anywhere the device's own recognizer is missing. */
export type SystemEngine = "apple-speech" | "windows-speech" | "phone-native" | "web-speech" | "fish-audio";

export type VoiceDevice =
  | { kind: "desktop"; os: "mac" | "windows" | "linux"; system: SystemEngine | null }
  | { kind: "phone"; os: "ios" | "android"; system: "phone-native" | null }
  | { kind: "browser"; system: "web-speech" | null };

export type ResolvedEngine =
  | { kind: "system"; engine: SystemEngine }
  | { kind: "none"; reason: "no-recognizer" };

/**
 * `serverListens`: the bot's server has a key that turns speech into text. It stands in when the device has no
 * recognizer of its own, so "none" means nothing at all here can listen.
 */
export function resolveEngine(device: VoiceDevice, serverListens = false): ResolvedEngine {
  const own = device.system && (device.system !== "fish-audio" || serverListens) ? device.system : null;
  // a phone records through its native plugin only; desktops and browsers can record in the page
  const engine = own ?? (serverListens && device.kind !== "phone" ? "fish-audio" : null);
  return engine ? { kind: "system", engine } : { kind: "none", reason: "no-recognizer" };
}

/** The words for "your device's built-in transcription" on the first-run sheet and in Settings. */
export function systemEngineWhere(device: VoiceDevice): "mac" | "windows" | "linux" | "iphone" | "android" | "browser" {
  if (device.kind === "desktop") return device.os;
  if (device.kind === "phone") return device.os === "ios" ? "iphone" : "android";
  return "browser";
}
