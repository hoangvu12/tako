export type SystemEngine = "apple-speech" | "windows-speech" | "phone-native" | "web-speech" | "fish-audio";

export type VoiceDevice =
  | { kind: "desktop"; os: "mac" | "windows" | "linux"; system: SystemEngine | null }
  | { kind: "phone"; os: "ios" | "android"; system: "phone-native" | null }
  | { kind: "browser"; system: "web-speech" | null };

export type ResolvedEngine =
  | { kind: "system"; engine: SystemEngine }
  | { kind: "none"; reason: "no-recognizer" };

export function resolveEngine(device: VoiceDevice, serverListens = false): ResolvedEngine {
  const own = device.system && (device.system !== "fish-audio" || serverListens) ? device.system : null;
  const engine = own ?? (serverListens && device.kind !== "phone" ? "fish-audio" : null);
  return engine ? { kind: "system", engine } : { kind: "none", reason: "no-recognizer" };
}

export function systemEngineWhere(device: VoiceDevice): "mac" | "windows" | "linux" | "iphone" | "android" | "browser" {
  if (device.kind === "desktop") return device.os;
  if (device.kind === "phone") return device.os === "ios" ? "iphone" : "android";
  return "browser";
}
