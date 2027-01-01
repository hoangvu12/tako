import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface FinishedVoice {
  name: string;
  recording?: string;
  copy: string;
}

const WAV_HEADER = Buffer.alloc(44);

export function savesAFinishedVoice(dataDir: string, { name, recording, copy }: FinishedVoice): void {
  const madeAt = 2, id = `own-${name.toLowerCase()}`, folder = join(dataDir, "own-voices", "voices", id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "voice.json"), JSON.stringify({
    id, name, madeWith: "pokka-mini", madeAt, agreedAt: 1, language: "en", part: { from: 0, to: 6 }, otherParts: [], words: null,
    recording: recording ? { name: "voice note.m4a", seconds: 8, bars: [0.5], read: false, noisy: false } : null,
  }));
  if (recording) writeFileSync(join(folder, "recording.wav"), Buffer.concat([WAV_HEADER, Buffer.from(recording)]));
  writeFileSync(join(folder, `pokka-mini-${madeAt}.voice`), copy);
}
