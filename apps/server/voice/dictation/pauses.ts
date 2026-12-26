const BYTES_PER_MS = 32;
const FRAME_MS = 32;
const FRAME_BYTES = FRAME_MS * BYTES_PER_MS;
const SPEECH_LEVEL = 0.015 * 32_768;
const SPEECH_FRAMES = 3;
const LEAD_FRAMES = Math.ceil(300 / FRAME_MS) + SPEECH_FRAMES;
const TAIL_FRAMES = Math.ceil(250 / FRAME_MS);
const PAUSE_MS = 500;
const WORD_GAP_MS = 160;
const CUT_AT_WORD_GAP_AFTER_FRAMES = 8_000 / FRAME_MS;
const LONGEST_FRAMES = Math.ceil(25_000 / FRAME_MS);

function levelOf(frame: Buffer): number {
  let sum = 0;
  for (let at = 0; at < frame.length; at += 2) sum += frame.readInt16LE(at) ** 2;
  return Math.sqrt(sum / (frame.length / 2 || 1));
}

export function createPauseCutter(onPiece: (pcm: Buffer) => void): { sound(pcm: Uint8Array): void; end(): void } {
  let rest: Buffer = Buffer.alloc(0);
  let frames: Buffer[] = [];
  let loudInARow = 0, quietMs = 0, spoke = false, lastLoud = -1;

  const cut = (where: "pause" | "mid-speech") => {
    const piece = Buffer.concat(frames.slice(0, lastLoud + 1 + TAIL_FRAMES));
    frames = where === "pause" ? frames.slice(-LEAD_FRAMES) : [];
    loudInARow = quietMs = 0;
    spoke = false;
    lastLoud = -1;
    onPiece(piece);
  };

  const hear = (frame: Buffer) => {
    frames.push(frame);
    if (levelOf(frame) > SPEECH_LEVEL) {
      loudInARow += 1;
      quietMs = 0;
      lastLoud = frames.length - 1;
      spoke ||= loudInARow >= SPEECH_FRAMES;
    } else {
      loudInARow = 0;
      quietMs += FRAME_MS;
    }
    if (!spoke) frames = frames.slice(-LEAD_FRAMES);
    else if (quietMs >= PAUSE_MS) cut("pause");
    else if (frames.length >= LONGEST_FRAMES || (frames.length >= CUT_AT_WORD_GAP_AFTER_FRAMES && quietMs >= WORD_GAP_MS)) cut("mid-speech");
  };

  return {
    sound(pcm) {
      rest = Buffer.concat([rest, pcm]);
      for (; rest.length >= FRAME_BYTES; rest = rest.subarray(FRAME_BYTES)) hear(rest.subarray(0, FRAME_BYTES));
    },
    end() {
      if (rest.length >= 2) hear(rest.subarray(0, rest.length - rest.length % 2));
      if (!spoke) return;
      lastLoud = frames.length - 1;
      cut("mid-speech");
    },
  };
}
