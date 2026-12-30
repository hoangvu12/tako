import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const NOWHERE = "127.0.0.1:9";
const at = (scheme: "http" | "ws", names: string[]) => Object.fromEntries(names.map((name) => [name, `${scheme}://${NOWHERE}`]));

export const NO_VOICE_SERVICE = {
  ...at("http", [
    "TAKO_ASSEMBLYAI_API", "TAKO_CARTESIA_API", "TAKO_DEEPGRAM_API", "TAKO_DICTATION_API", "TAKO_ELEVENLABS_API", "TAKO_ELEVENLABS_CALLS_API", "TAKO_FISH_AUDIO_API",
    "TAKO_GEMINI_API", "TAKO_GEMINI_TTS_API", "TAKO_OPENAI_TTS_API", "TAKO_SPEAKING_API", "TAKO_XAI_TTS_API", "TAKO_XAI_VOICE_API",
  ]),
  ...at("ws", ["TAKO_DEEPGRAM_AGENT_URL", "TAKO_GEMINI_LIVE_URL", "TAKO_OPENAI_LIVE_URL", "TAKO_XAI_REALTIME_URL"]),
};

export interface FinishedVoice {
  name: string;
  recording: string;
  copy: string;
}

export function savesAFinishedVoice(dataDir: string, { name, recording, copy }: FinishedVoice): void {
  const madeAt = 2, id = `own-${name.toLowerCase()}`, folder = join(dataDir, "own-voices", "voices", id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "voice.json"), JSON.stringify({
    id, name, madeWith: "pokka-mini", madeAt, agreedAt: 1, language: "en", part: { from: 0, to: 6 }, otherParts: [], words: null,
    recording: { name: "voice note.m4a", seconds: 8, bars: [0.5], read: false, noisy: false },
  }));
  writeFileSync(join(folder, "recording.wav"), recording);
  writeFileSync(join(folder, `pokka-mini-${madeAt}.voice`), copy);
}
