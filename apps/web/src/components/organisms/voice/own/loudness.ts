const loudnessOf = (samples: Float32Array): number => {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / (samples.length || 1));
};

const A_LOUD_VOICE = 0.25;
const QUIET_VOICES_SHOW_TOO = 0.8;
const asHeardLive = (loudness: number): number => Math.min(1, (loudness / A_LOUD_VOICE) ** QUIET_VOICES_SHOW_TOO);

const FRAMES_IN_A_MOMENT = 5;

export function momentsIn(frames: readonly Float32Array[]): number[] {
  return Array.from({ length: Math.floor(frames.length / FRAMES_IN_A_MOMENT) }, (_, at) => {
    const loudness = frames.slice(at * FRAMES_IN_A_MOMENT, (at + 1) * FRAMES_IN_A_MOMENT).map(loudnessOf);
    return asHeardLive(Math.hypot(...loudness) / Math.sqrt(FRAMES_IN_A_MOMENT));
  });
}

const MOMENT_SECONDS = 0.08;

export async function heardIn(sound: Blob): Promise<{ bars: number[]; seconds: number }> {
  const decoded = await new OfflineAudioContext(1, 1, 24_000).decodeAudioData(await sound.arrayBuffer());
  const samples = decoded.getChannelData(0), moment = Math.ceil(decoded.sampleRate * MOMENT_SECONDS);
  const bars = Array.from({ length: Math.ceil(samples.length / moment) }, (_, at) => loudnessOf(samples.subarray(at * moment, (at + 1) * moment)));
  const loudest = Math.max(...bars) || 1;
  return { bars: bars.map((bar) => bar / loudest), seconds: decoded.duration };
}
