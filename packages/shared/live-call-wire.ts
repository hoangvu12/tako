import type { CallTrouble } from "./voice-call.ts";
import type { RefusedModel, VoiceServiceId } from "./voice-services.ts";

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

/** The one call a harness runs. Never carries a key or any speech. */
export interface LiveCallState {
  callId: string;
  botId: string;
  threadId: string;
  client: LiveClient;
  service: VoiceServiceId;
  /** epoch ms when the session was created */
  startedAt: number;
  status: LiveCallStatus;
  endReason?: LiveEndReason;
  /** present when the call ended on a problem */
  trouble?: CallTrouble;
  /** present when that problem is a model the service would not start with */
  refusedModel?: RefusedModel;
  /** The name of the computer `trouble` is about. */
  device?: string;
  /** The computer the call was made on, when that is another one. */
  calledFrom?: { id: string; name: string };
  /** A voice, speed or language picked during the call that its service can only use from the next one on. */
  changesNextCall?: true;
  /** On hold: no line to the service is open until the same caller starts the call again. */
  paused?: true;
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
