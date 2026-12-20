// the app's names for what a bot is doing, and the pixel engine's state and reaction each one draws as
import type { PixelReaction, PixelState } from "@/pixel/engine";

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

export const PIXEL_STATE_OF: Record<MarkState, PixelState> = {
  idle: "idle", listening: "listening", thinking: "thinking", streaming: "working", searching: "searching",
  reading: "searching", working: "working", coding: "working", running: "working", computing: "thinking",
  controlling: "working", waiting: "waiting", blocked: "waiting", finished: "done", failed: "error",
  sleeping: "sleeping", waking: "waking", happy: "happy", excited: "excited", laughing: "excited", proud: "happy",
  curious: "listening", playful: "happy", shy: "idle", surprised: "surprised", suspicious: "confused", angry: "error",
  confused: "confused", sad: "sad", drowsy: "sleeping", bored: "waiting", scared: "surprised", celebrate: "excited",
  approving: "happy", orbit: "thinking", radar: "searching", progress: "working", spawning: "happy",
  loading: "thinking", dictating: "listening", sending: "working", receiving: "listening", uploading: "working",
  writing: "working", alerting: "surprised", bouncing: "excited", "powering-down": "sleeping", humming: "happy",
  notifying: "happy", dragging: "surprised", logo: "idle", showcase: "happy", turntable: "idle",
};

const PIXEL_NAMES = new Set<string>(Object.values(PIXEL_STATE_OF));

/** The pixel state any app, dashboard or older state name draws as; unknown names rest. */
export function pixelState(state: string | null | undefined): PixelState {
  if (!state) return "idle";
  if (Object.hasOwn(PIXEL_STATE_OF, state)) return PIXEL_STATE_OF[state as MarkState];
  if (PIXEL_NAMES.has(state)) return state as PixelState;
  return Object.hasOwn(STATE_ALIAS, state) ? STATE_ALIAS[state]! : "idle";
}
const STATE_ALIAS: Record<string, PixelState> = {
  asleep: "sleeping", sleep: "sleeping", listen: "listening", think: "thinking", search: "searching", busy: "working",
  startled: "surprised", excite: "excited", laugh: "excited", joy: "happy", typing: "working", wait: "waiting",
  love: "love", done: "done", error: "error",
};

const REACTION: Record<string, PixelReaction> = {
  hop: "hop", greet: "wobble", startle: "squish", surprise: "squish", cheer: "boing", celebrate: "boing", nod: "nod",
  spin: "spin", twirl: "spin", wiggle: "wobble", lookAround: "nod", peek: "nod", open: "hop", tap: "poke", bounce: "hop",
  perk: "boing", shake: "wobble", squish: "squish", dizzy: "dizzy", nudge: "nod", huff: "wobble", sigh: "nod",
  laugh: "boing", stretch: "hop", swell: "hop", dip: "nod", heart: "heart", love: "heart", boing: "boing", wobble: "wobble",
};

/** The pixel reaction an app or dashboard reaction plays; null for none. */
export function pixelReaction(kind: string): PixelReaction | null {
  return Object.hasOwn(REACTION, kind) ? REACTION[kind]! : null;
}

export const EXPRESSION_STATES: MarkState[] = ["idle", "happy", "surprised", "sad", "sleeping", "confused", "happy", "listening", "confused"];

const f2 = (v: number) => Math.round(v * 100) / 100;
const HOVER_REACH_MARKS = 0.5;

/** Where a mark drawn in rect looks for a pointer at (x, y): -1..1 on each axis (x right, y down), full at half a mark's width away. */
export function hoverGaze(rect: { left: number; top: number; width: number; height: number }, x: number, y: number): MarkGaze {
  const reach = Math.max(rect.width, 1) * HOVER_REACH_MARKS;
  const toward = (offset: number) => f2(Math.min(1, Math.max(-1, offset / reach)));
  return { x: toward(x - (rect.left + rect.width / 2)), y: toward(y - (rect.top + rect.height / 2)) };
}
