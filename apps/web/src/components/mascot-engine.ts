
/** Every state a bot's mark can be asked to show. */
export const MARK_STATES = [
  "idle", "listening", "thinking", "streaming", "searching", "reading", "working", "coding", "running",
  "computing", "controlling", "waiting", "blocked", "finished", "failed", "sleeping", "waking", "happy",
  "excited", "laughing", "proud", "curious", "playful", "shy", "surprised", "suspicious", "angry",
  "confused", "sad", "drowsy", "bored", "scared", "celebrate", "approving", "orbit", "radar", "progress",
  "spawning", "loading", "dictating", "sending", "receiving", "uploading", "writing", "alerting", "bouncing",
  "powering-down", "humming", "notifying", "dragging", "logo", "showcase", "turntable",
] as const;
export type MarkState = (typeof MARK_STATES)[number];

/** App moments a mark answers with a short move. `open`: its bot was chosen. `tap`: the mark itself was double-clicked. */
export type MarkReaction = "hop" | "greet" | "startle" | "cheer" | "nod" | "spin" | "wiggle" | "lookAround" | "open" | "tap";
export type MarkPoke = "spin" | "bounce" | "nod";
export type MarkGaze = { x: number; y: number };

export const EXPRESSION_STATES: MarkState[] = ["idle", "happy", "surprised", "sad", "sleeping", "confused", "happy", "listening", "confused"];

const f2 = (v: number) => Math.round(v * 100) / 100;
const HOVER_REACH_MARKS = 0.5;

export function hoverGaze(rect: { left: number; top: number; width: number; height: number }, x: number, y: number): MarkGaze {
  const reach = Math.max(rect.width, 1) * HOVER_REACH_MARKS;
  const toward = (offset: number) => f2(Math.min(1, Math.max(-1, offset / reach)));
  return { x: toward(x - (rect.left + rect.width / 2)), y: toward(y - (rect.top + rect.height / 2)) };
}
