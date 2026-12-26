// OpenAI speech with the key under API keys.
import type { Audio, Voice } from "./elevenlabs.ts";
import { speakWith } from "./http-audio.ts";

const OPENAI_TTS_MODEL = "gpt-4o-mini-tts";
const API = "https://api.openai.com/v1";
const VOICES = ["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"];

export function listVoices(): Voice[] {
  return VOICES.map((id) => ({ id, label: id[0]!.toUpperCase() + id.slice(1) }));
}

export function isSupportedVoice(voiceId: string | undefined): boolean {
  return voiceId !== undefined && VOICES.includes(voiceId);
}

export async function synthesize(text: string, voiceId: string, key: string): Promise<Audio> {
  if (!isSupportedVoice(voiceId)) throw new Error("Pick an OpenAI voice from the voice list.");
  return speakWith("OpenAI", `${API}/audio/speech`, {
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: OPENAI_TTS_MODEL, input: text, voice: voiceId, response_format: "mp3" }),
  });
}
