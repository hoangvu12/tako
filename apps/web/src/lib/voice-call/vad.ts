const TUNING = {
  marginDb: 11,
  bargeMarginDb: 17,
  startMs: 90,
  bargeStartMs: 200,
  endMs: 560,
  minLevelDb: -52,
  calibrateMs: 400,
  maxCrest: 9,
  gateDb: 7,
};

const FLOOR_PERCENTILE = 0.2;
const FLOOR_FRAMES = 96;

export type VadEvent = "start" | "end" | null;

export function rmsOf(frame: Float32Array): number {
  let sum = 0;
  for (const sample of frame) sum += sample * sample;
  return Math.sqrt(sum / Math.max(1, frame.length));
}

export function levelDb(frame: Float32Array): number {
  const rms = rmsOf(frame);
  return rms > 0 ? 20 * Math.log10(rms) : -100;
}

/** Peak over RMS: about 1.4 for a steady tone, 3 to 6 for a voice, far higher for a click. */
export function crestOf(frame: Float32Array): number {
  let peak = 0;
  for (const sample of frame) peak = Math.max(peak, Math.abs(sample));
  const rms = rmsOf(frame);
  return rms > 0 ? peak / rms : 0;
}

export class Vad {
  floorDb = -60;
  speaking = false;
  private voicedMs = 0;
  private quietMs = 0;
  lastVoiceAt = 0;
  private heardMs = 0;
  private readonly quiet = new Float32Array(FLOOR_FRAMES);
  private quietCount = 0;
  private quietAt = 0;

  get endMs(): number {
    return TUNING.endMs;
  }

  reset(): void {
    this.speaking = false;
    this.voicedMs = 0;
    this.quietMs = 0;
  }

  gated(level: number): number {
    return Math.max(0, Math.min(1, (level - this.floorDb - TUNING.gateDb) / 30));
  }

  private learn(level: number): void {
    this.quiet[this.quietAt] = level;
    this.quietAt = (this.quietAt + 1) % FLOOR_FRAMES;
    this.quietCount = Math.min(FLOOR_FRAMES, this.quietCount + 1);
    if (this.quietCount < 8 || this.quietAt % 8 !== 0) return;
    const sorted = Array.from(this.quiet.subarray(0, this.quietCount)).sort((a, b) => a - b);
    const target = sorted[Math.floor((sorted.length - 1) * FLOOR_PERCENTILE)]!;
    this.floorDb = Math.min(-30, Math.max(-80, this.floorDb + (target - this.floorDb) * 0.35));
  }

  feed(level: number, frameMs: number, now: number, botSpeaking = false, crest = 0): VadEvent {
    if (this.heardMs < TUNING.calibrateMs) {
      const weight = frameMs / (this.heardMs + frameMs);
      this.floorDb = this.heardMs === 0 ? Math.max(-80, Math.min(-30, level)) : Math.max(-80, Math.min(-30, this.floorDb + (level - this.floorDb) * weight));
      this.heardMs += frameMs;
      this.learn(level);
      return null;
    }
    const margin = botSpeaking ? TUNING.bargeMarginDb : TUNING.marginDb;
    const loud = level >= Math.max(this.floorDb + margin, TUNING.minLevelDb);
    const voiced = loud && crest <= TUNING.maxCrest;
    if (!loud && !this.speaking) {
      if (level < this.floorDb) this.floorDb = Math.max(-80, this.floorDb + (level - this.floorDb) * 0.25);
      this.learn(level);
    }
    if (voiced) {
      this.voicedMs += frameMs;
      this.quietMs = 0;
      this.lastVoiceAt = now;
      const needed = botSpeaking ? TUNING.bargeStartMs : TUNING.startMs;
      if (!this.speaking && this.voicedMs >= needed) {
        this.speaking = true;
        return "start";
      }
      return null;
    }
    this.quietMs += frameMs;
    if (!this.speaking) {
      this.voicedMs = Math.max(0, this.voicedMs - frameMs * 2);
      return null;
    }
    if (this.quietMs >= TUNING.endMs) {
      this.speaking = false;
      this.voicedMs = 0;
      return "end";
    }
    return null;
  }
}

const TRAILING = new RegExp(`(?:^|\\s)(?:${[
  "and", "but", "so", "or", "because", "um+", "uh+", "like", "the", "a", "an", "to", "with", "of", "for", "if", "then", "which", "that",
  "e", "mas", "então", "porque", "que", "de", "do", "da", "com", "para", "pra", "ou", "um", "uma", "o", "se", "tipo",
  "y", "pero", "entonces", "con", "el", "la", "del", "en", "eh+", "ah+",
].join("|")})[,.…]?$`, "iu");

export function soundsUnfinished(text: string): boolean {
  return TRAILING.test(text.trim());
}
