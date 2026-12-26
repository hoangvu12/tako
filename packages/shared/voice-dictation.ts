/** The text frames of GET /api/voice/dictation (a WebSocket), from the server. */
export type DictationFrame =
  | { type: "open" }
  /** The whole take: its fixed part and its faint part, which the next frame may change. */
  | { type: "words"; settled: string; loose: string }
  /** The whole take, and the last frame. */
  | { type: "done"; text: string }
  /** The last frame; the words so far stay the person's. */
  | { type: "failed"; why: "nothing-set-up" | "english-only" | "refused" | "allowance" | "network" | "service" };

/** The page's text frame; its binary frames are the microphone: 16-bit mono PCM at 16 kHz, from the moment the socket opens.
 * Closing the socket cancels the take. */
export type DictationPageFrame = { type: "finish" };
