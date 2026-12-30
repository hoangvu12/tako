import { execFileSync } from "node:child_process";

const HEADER_BYTES = 44;

export const robotVoice = (words: string): Buffer => execFileSync("espeak-ng", ["-v", "en-us", "-s", "150", "--stdout", words], { maxBuffer: 1 << 26 });

export const pcmOf = (wav: Buffer): { rate: number; samples: Buffer } => ({ rate: wav.readUInt32LE(24), samples: wav.subarray(wav.indexOf("data") + 8) });

export function wavOf(rate: number, sampleBytes: number, spoken: ReadonlyArray<{ at: number; samples: Buffer }>): Buffer {
  const wav = Buffer.alloc(HEADER_BYTES + sampleBytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(sampleBytes, 40);
  for (const { at, samples } of spoken) samples.copy(wav, HEADER_BYTES + at * rate * 2);
  return wav;
}
