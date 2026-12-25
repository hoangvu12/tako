const LEAD_S = 0.02;

interface Piece {
  at: number;
  seconds: number;
  source: AudioBufferSourceNode;
}

export class VoicePlayer {
  private readonly context: AudioContext;
  private readonly analyser: AnalyserNode;
  private readonly scope: Float32Array<ArrayBuffer>;
  private readonly finished: (heardMs: number) => void;
  private pieces: Piece[] = [];
  private over = false;

  constructor(rate: number, finished: (heardMs: number) => void) {
    this.context = new AudioContext({ sampleRate: rate });
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 512;
    this.scope = new Float32Array(this.analyser.fftSize);
    this.analyser.connect(this.context.destination);
    this.finished = finished;
    void this.context.resume().catch(() => {});
  }

  beginTurn(): void {
    this.over = false;
  }

  add(pcm: ArrayBuffer): void {
    const samples = new Int16Array(pcm);
    if (!samples.length) return;
    const buffer = this.context.createBuffer(1, samples.length, this.context.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) channel[i] = samples[i]! / 0x8000;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser);
    const last = this.pieces.at(-1);
    const piece = { at: Math.max(this.context.currentTime + LEAD_S, last ? last.at + last.seconds : 0), seconds: buffer.duration, source };
    this.pieces.push(piece);
    source.onended = () => { if (this.over && this.pieces.at(-1) === piece) this.finish(); };
    source.start(piece.at);
  }

  end(): void {
    this.over = true;
    const last = this.pieces.at(-1);
    if (!last || last.at + last.seconds <= this.context.currentTime) this.finish();
  }

  stop(): number {
    const heardUntil = this.context.currentTime - this.context.outputLatency;
    let heard = 0;
    for (const { at, seconds, source } of this.pieces) {
      heard += Math.min(Math.max(heardUntil - at, 0), seconds);
      source.onended = null;
      source.stop();
    }
    this.pieces = [];
    this.over = false;
    return Math.round(heard * 1000);
  }

  level(): number {
    this.analyser.getFloatTimeDomainData(this.scope);
    return loudness(this.scope);
  }

  close(): void {
    this.stop();
    void this.context.close().catch(() => {});
  }

  private finish(): void {
    const heard = this.pieces.reduce((sum, { seconds }) => sum + seconds, 0);
    this.pieces = [];
    this.over = false;
    this.finished(Math.round(heard * 1000));
  }
}

const SPEECH_TO_MIDDLE = 4;

export function loudness(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.min(1, Math.sqrt(sum / samples.length) * SPEECH_TO_MIDDLE);
}
