const LEAD_S = 0.02;

interface Piece {
  at: number;
  seconds: number;
  source: AudioBufferSourceNode;
}

interface Turn {
  id: string | null;
  pieces: Piece[];
  over: boolean;
}

export class VoicePlayer {
  private readonly context: AudioContext;
  private readonly analyser: AnalyserNode;
  private readonly scope: Float32Array<ArrayBuffer>;
  private readonly played: (turn: string | null, ms: number) => void;
  private turns: Turn[] = [];

  constructor(rate: number, played: (turn: string | null, ms: number) => void) {
    this.context = new AudioContext({ sampleRate: rate });
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 512;
    this.scope = new Float32Array(this.analyser.fftSize);
    this.analyser.connect(this.context.destination);
    this.played = played;
    void this.context.resume().catch(() => {});
  }

  get silent(): boolean {
    return !this.turns.length;
  }

  beginTurn(id: string | null): void {
    this.end();
    this.turns.push({ id, pieces: [], over: false });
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
    if (this.silent) this.beginTurn(null);
    const turn = this.turns.at(-1)!;
    const last = this.turns.flatMap(({ pieces }) => pieces).at(-1);
    const piece = { at: Math.max(this.context.currentTime + LEAD_S, last ? last.at + last.seconds : 0), seconds: buffer.duration, source };
    turn.pieces.push(piece);
    source.onended = () => { if (turn.over && turn.pieces.at(-1) === piece) this.finish(turn); };
    source.start(piece.at);
  }

  end(): void {
    const turn = this.turns.at(-1);
    if (!turn) return;
    turn.over = true;
    const last = turn.pieces.at(-1);
    if (!last || last.at + last.seconds <= this.context.currentTime) this.finish(turn);
  }

  stop(): Array<{ turn: string | null; ms: number }> {
    const heardUntil = this.context.currentTime - this.context.outputLatency;
    const heard = this.turns.map(({ id, pieces }) => {
      let played = 0;
      for (const { at, seconds, source } of pieces) {
        played += Math.min(Math.max(heardUntil - at, 0), seconds);
        source.onended = null;
        source.stop();
      }
      return { turn: id, ms: Math.round(played * 1000) };
    });
    this.turns = [];
    return heard;
  }

  level(): number {
    this.analyser.getFloatTimeDomainData(this.scope);
    return loudness(this.scope);
  }

  close(): void {
    this.stop();
    void this.context.close().catch(() => {});
  }

  private finish(turn: Turn): void {
    if (!this.turns.includes(turn)) return;
    this.turns = this.turns.filter((other) => other !== turn);
    this.played(turn.id, Math.round(turn.pieces.reduce((sum, { seconds }) => sum + seconds, 0) * 1000));
  }
}

const SPEECH_TO_MIDDLE = 4;

export function loudness(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.min(1, Math.sqrt(sum / samples.length) * SPEECH_TO_MIDDLE);
}
