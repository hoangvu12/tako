import type { LiveCallState } from "./live-call-wire.ts";

/** Why a call cannot start or go on, as a person can act on it. */
export type CallTrouble = "nothing-set-up" | "key" | "network" | "mic-refused" | "mic-missing" | "allowance" | "service" | "busy";

/** The sound socket's text frames to the page. Its binary frames are the voice: 16-bit mono PCM of the last `voice` frame's turn. */
export type CallFrame =
  | { type: "open" }
  | { type: "person"; speaking: boolean }
  /** `text` is the whole turn so far; a cut-off turn arrives once more with only what was heard. */
  | { type: "words"; id: string; who: "person" | "bot"; text: string; final: boolean }
  | { type: "voice"; turn: string }
  /** No more sound comes for this turn; what was sent still plays. */
  | { type: "voice-end"; turn: string }
  /** Stop playing now, this turn and those before it, and answer with `heard` for each that has not played to its end. */
  | { type: "stop"; turn: string }
  | { type: "ended"; trouble?: CallTrouble };

/** The page's text frames; its binary frames are the microphone: 16-bit mono PCM at 16 kHz.
 * `heard` says how much of a turn was played, once it has played to its end or was stopped. */
export type CallPageFrame = { type: "heard"; turn: string; ms: number };

/** How the page sends and hears sound, from the answer to a call's start. */
export type CallSound =
  | { kind: "relay"; outputRate: number }
  | { kind: "direct"; answer: string };

/** The answer to POST /api/voice/call/start. */
export type CallStart =
  | { call: LiveCallState; sound: CallSound }
  /** "offer": ask again with the page's connection offer. "turns": the voice on the home computer holds this one, which needs no call here. */
  | { next: "offer" | "turns" };

/** One thing said on a finished call. Kept on the home computer only and never shown to the bot. */
export interface CallTurn {
  id: string;
  who: "person" | "bot";
  text: string;
  /** epoch ms */
  at: number;
}

