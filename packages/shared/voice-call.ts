import type { FailedThinker, LiveCallState } from "./live-call-wire.ts";
import type { KeyedService, PresetNeed, SpeakingId } from "./voice-presets.ts";
import type { RefusedModel } from "./voice-services.ts";

/** Why a call cannot start or go on, as a person can act on it. */
export type CallTrouble = "nothing-set-up" | "key" | "network" | "mic-refused" | "mic-missing" | "allowance" | "service" | "busy"
  | "gone"
  /** `device` names the computer the bot lives on, which is offline or gives no answer. */
  | "bot-away"
  /** Home has the service's key and cannot be reached. */
  | "key-away"
  /** Home, which knows where every bot lives, cannot be reached. */
  | "home-away"
  | "bot-moving"
  /** Tako is updating, backing up, starting, or still learning what its other computers have. */
  | "not-ready"
  | "signed-out"
  | "ended"
  | "app-failed";

/** How often the home server sends `alive` on a call's sound socket. A page that has had one and then gets none for
 * three of these takes its line for lost: a browser's page cannot see the socket's own pings. */
export const CALL_ALIVE_MS = 4_000;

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
  /** `refusedModel` is the reason when it is there: say so instead of `trouble`'s own text. `device` names the computer
   * `trouble` is about, `failedService` the service, when that is not the call's own. `quit`: Tako on the computer that held the call is closing. */
  | { type: "ended"; trouble?: CallTrouble; failedService?: KeyedService; failedThinker?: FailedThinker; need?: PresetNeed; refusedModel?: RefusedModel; device?: string; quit?: true }
  | { type: "alive" };

/** The page's text frames; its binary frames are the microphone: 16-bit mono PCM at 16 kHz.
 * `heard` says how much of a turn was played, once it has played to its end or was stopped.
 * `pause` puts the call on hold: the service's line closes, and the call waits for the same caller to start it again. */
export type CallPageFrame = { type: "heard"; turn: string; ms: number } | { type: "pause" };

export type CallSound =
  | { kind: "relay"; outputRate: number }
  | { kind: "direct"; answer: string };

/** The answer to POST /api/voice/call/start. */
export type CallStart =
  | { call: LiveCallState; sound: CallSound }
  /** "offer": ask again with the page's connection offer. */
  | { next: "offer" };

/** The same route's answer when the call could not start. */
export interface CallStartRefusal {
  error: string;
  trouble: CallTrouble;
  service?: SpeakingId;
  /** The service `trouble` is about, when that is not `service`: the one that hears in a call of separate parts. */
  failedService?: KeyedService;
  failedThinker?: FailedThinker;
  /** What the preset in use still lacks, when that is the reason. Say so instead of `trouble`'s own text. */
  need?: PresetNeed;
  /** The name of the computer `trouble` is about. */
  device?: string;
  /** The chosen language, when it is the reason: the service, or the agent picked for it, holds no call in it. Say so instead of `trouble`'s own text; trying again does not help. */
  language?: string;
  /** The picked model, when it is the reason. Say so instead of `trouble`'s own text; trying again does not help. */
  refusedModel?: RefusedModel;
  /** Tako on the computer that was to hold the call is closing. */
  quit?: true;
}

/** One thing said on a finished call. Kept on the home computer only and never shown to the bot. */
export interface CallTurn {
  id: string;
  who: "person" | "bot";
  text: string;
  /** epoch ms */
  at: number;
  /** A result the bot gave on the call that the person did not hear to its end. */
  notHeard?: true;
}

