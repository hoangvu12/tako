import { FRAME_SAMPLES, MIC_SAMPLE_RATE, toPcm16 } from "../voice-input/mic-capture";

export const FRAME_MS = (FRAME_SAMPLES / MIC_SAMPLE_RATE) * 1000;

export class FrameRing {
  private readonly frames: Float32Array[] = [];
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  push(frame: Float32Array): void {
    this.frames.push(frame);
    if (this.frames.length > this.limit) this.frames.shift();
  }

  take(): Float32Array[] {
    return this.frames.splice(0, this.frames.length);
  }
}

export function joinFrames(frames: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(frames.reduce((sum, frame) => sum + frame.length, 0));
  let at = 0;
  for (const frame of frames) {
    out.set(frame, at);
    at += frame.length;
  }
  return out;
}

export function wavBytes(samples: Float32Array, rate = MIC_SAMPLE_RATE): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  new Int16Array(buffer, 44).set(toPcm16(samples));
  return buffer;
}
