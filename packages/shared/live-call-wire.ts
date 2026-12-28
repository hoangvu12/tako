import type { CallTrouble } from "./voice-call.ts";
import type { KeyedService, PresetNeed, SpeakingId } from "./voice-presets.ts";
import type { RefusedModel } from "./voice-services.ts";
import type { VoiceListId } from "./wire.ts";

/** Which app holds the microphone of a call: the desktop app (its own
 * page or a server's page in it), a web browser, or a phone. Self-declared;
 * for display and logs only. The phone apps show a value they do not know as
 * "another device". */
export type LiveClient = "desktop" | "web" | "ios" | "android";
export type LiveCallStatus = "connecting" | "live" | "ending" | "ended";
/** Why a call ended. "signed-out": the sign-in or paired phone that started
 * it was signed out, revoked or unpaired. A client that does not know a
 * reason shows plain "Call ended.". */
export type LiveEndReason = "hung-up" | "idle" | "expired" | "connection-lost" | "deleted" | "shutdown" | "signed-out" | "error";

/** Present where `trouble` is about the AI that thinks in a call of separate parts, not about a voice service.
 * `why`: what the person can do something about. `said`: any other reason it would not start, in its own words, in English. */
export interface FailedThinker { why?: "signed-out" | "used-up"; said?: string }

/** The one call a harness runs. Never carries a key or any speech. */
export interface LiveCallState {
  callId: string;
  botId: string;
  threadId: string;
  client: LiveClient;
  service: SpeakingId;
  /** The name of the person's own preset this call runs with. Absent with a built-in preset. */
  presetName?: string;
  /** epoch ms when the session was created */
  startedAt: number;
  status: LiveCallStatus;
  endReason?: LiveEndReason;
  /** present when the call ended on a problem */
  trouble?: CallTrouble;
  /** The service `trouble` is about, when that is not `service`. */
  failedService?: KeyedService;
  failedThinker?: FailedThinker;
  /** What a part of the call lacks before it can go on: `trouble` is about this. */
  need?: PresetNeed;
  /** present when that problem is a model the service would not start with */
  refusedModel?: RefusedModel;
  /** The name of the computer `trouble` is about. */
  device?: string;
  /** The computer the call was made on, when that is another one. */
  calledFrom?: { id: string; name: string };
  /** The list of voices whose picks, and any speed, this call takes at once. Absent: they start with the next call. A language always does. */
  picksFrom?: VoiceListId;
  /** On hold: no line to the service is open until the same caller starts the call again. */
  paused?: true;
  heldAt?: number;
  heldMs?: number;
}

/** One finished call, written once when a call that went live ends. Never carries speech. */
export interface LiveCallRecord {
  callId: string;
  botId: string;
  client: LiveClient;
  /** epoch ms, = LiveCallState.startedAt */
  startedAt: number;
  /** epoch ms when the call ended */
  endedAt: number;
  /** whole seconds */
  seconds: number;
  endReason: LiveEndReason;
  /** only when LLM thread titles are on and the engine can generateText */
  title?: string;
}
