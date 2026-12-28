export type VoiceLine = {
  partial?: boolean;
  text?: string;
  error?: string;
  utteranceFinal?: boolean;
  speechStart?: number;
  speechDuration?: number;
};
export type VoiceEnd = { code: number | null; reason?: string; message?: string };

export interface VoiceStartOptions {
  endpointMs?: number;
  locale?: string;
  vocabulary?: string[];
}

export interface VoiceBridge {
  speechStart(options?: VoiceStartOptions): Promise<void>;
  speechStop(): Promise<void>;
  speechFinish?(): Promise<void>;
  onSpeechTranscript(cb: (line: VoiceLine) => void): () => void;
  onSpeechEnd(cb: (info: VoiceEnd) => void): () => void;
  onSpeechLevel?(cb: (level: number) => void): () => void;
}

export function createVoiceEvents() {
  const transcripts = new Set<(line: VoiceLine) => void>();
  const ends = new Set<(info: VoiceEnd) => void>();
  const levels = new Set<(level: number) => void>();
  const add = <T,>(set: Set<T>, cb: T) => {
    set.add(cb);
    return () => {
      set.delete(cb);
    };
  };
  return {
    transcript: (line: VoiceLine) => [...transcripts].forEach((cb) => cb(line)),
    end: (info: VoiceEnd) => [...ends].forEach((cb) => cb(info)),
    level: (value: number) => [...levels].forEach((cb) => cb(value)),
    onSpeechTranscript: (cb: (line: VoiceLine) => void) => add(transcripts, cb),
    onSpeechEnd: (cb: (info: VoiceEnd) => void) => add(ends, cb),
    onSpeechLevel: (cb: (level: number) => void) => add(levels, cb),
  };
}

export function levelOf(frame: Float32Array): number {
  let sum = 0;
  for (const sample of frame) sum += sample * sample;
  const rms = Math.sqrt(sum / (frame.length || 1));
  return Math.min(1, Math.sqrt(rms * 6));
}
