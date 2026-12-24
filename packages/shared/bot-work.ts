import type { ComputerUnavailable } from "./computer-use.ts";

export interface BotRef { botId: string; name: string }

export type StoppedBy = { kind: "person" } | ({ kind: "bot" } & BotRef);

/** withheld: the other bot answered, and what it said may not be shared with this chat. */
export type BotJobState = "waiting" | "offline" | "working" | "needs-answer" | "needs-ok" | "replied" | "failed" | "withheld" | "stopped";

/** WireMessage.botJob: the one line a job has in a chat, patched in place as its state changes. */
export interface WireBotJob {
  id: string;
  side: "asked" | "received";
  peer: BotRef;
  title: string;
  state: BotJobState;
  stoppedBy?: StoppedBy;
  /** Where the open question or permission is, while the state is needs-answer or needs-ok. */
  at?: { botId: string; threadId: string; messageId: string; /** What it asks, on the line in the working bot's own chat only. */ label?: string };
  redoOf?: string;
  why?: string;
}

/** What a message in the conversation between two bots is to the job with this `id`. */
export interface WireJobPart { id: string; part: "request" | "change" | "question" | "answer" }

export interface WireOpenBotJob {
  id: string;
  peer: BotRef;
  title: string;
  startedAt: number;
  state: Extract<BotJobState, "waiting" | "offline" | "working" | "needs-answer" | "needs-ok">;
}

/** WireMessage.opened: the one line of a subagent this chat opened, patched in place. */
export interface WireOpenedThread {
  botId: string;
  threadId: string;
  title: string;
  state: "running" | "finished" | "failed" | "stopped";
  stoppedBy?: StoppedBy;
  /** The Device it runs on, when that is another one. */
  device?: string;
}

export interface WireCommand {
  id: string;
  label: string;
  command: string;
  startedAt: number;
  endedAt?: number;
  state: "running" | "done" | "failed" | "stopped";
  canStop: boolean;
}

export type WireEvent =
  | { kind: "wait"; for: "computer" | "browser"; state: "waiting" | "done" | "stopped"; ms?: number; why?: string }
  | { kind: "wait"; for: "cloud"; state: "waiting"; why?: string }
  | { kind: "ai"; state: "switched" | "answered-instead" | "still-limited" | "cannot-continue" | "retrying" | "reconnected"; name?: string; until?: number; pickModel?: true; why?: string }
  | { kind: "batch"; done: number; total: number; until?: number; why?: string }
  | { kind: "app"; state: "not-connected" | "added" | "updated" | "removed"; name: string; why?: string }
  | { kind: "routine"; state: "paused" | "stopped" | "done" | "could-not-check" | "checking-again"; name: string; at?: number; why?: string }
  | { kind: "same-name"; name: string; why?: string }
  /** `lost`: the device went away while the bot worked there. `stopped`: the person pressed Stop or Esc there. */
  | { kind: "computer"; state: ComputerUnavailable | "lost" | "stopped"; name: string; why?: string }
  | { kind: "answered-for-you"; peer: BotRef };
