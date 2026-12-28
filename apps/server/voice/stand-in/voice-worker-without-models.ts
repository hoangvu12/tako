import { loudnessOf } from "./voice-loudness.ts";

if (process.argv[1]?.includes("voice-worker")) {
  const { LocalVoiceEngine } = await import("../../local-voice/engine.ts");
  LocalVoiceEngine.prototype.warm = async () => {};
  LocalVoiceEngine.prototype.speak = async (_text, voice) => new Float32Array(12_000).fill(loudnessOf(voice));
  LocalVoiceEngine.prototype.transcribe = async () => "How are you?";
}
