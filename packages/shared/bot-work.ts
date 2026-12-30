import type { ComputerUnavailable } from "./computer-use.ts";

export interface BotRef { botId: string; name: string }

export type StoppedBy = { kind: "person" } | ({ kind: "bot" } & BotRef);

export type SentMessageState = "waiting" | "working" | "answered" | "ended" | "stopped" | "not-delivered";

export interface WireMessageToBot {
  id: string;
  to: BotRef;
  /** The chat the message stands in; absent until it arrived there. */
  threadId?: string;
  text: string;
  state: SentMessageState;
  why?: string;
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
  | { kind: "ai"; state: "switched" | "answered-instead" | "still-limited" | "cannot-continue" | "retrying" | "reconnected"; name?: string; until?: number; pickModel?: true; why?: string }
  | { kind: "batch"; done: number; total: number; until?: number; why?: string }
  | { kind: "app"; state: "added" | "updated" | "removed"; name: string; why?: string }
  | { kind: "project"; state: "added"; name: string }
  | { kind: "moved"; state: "moved" | "stayed"; name: string; why?: string }
  | { kind: "routine"; state: "paused" | "stopped" | "done" | "could-not-check"; name: string; why?: string }
  | { kind: "same-name"; name: string; why?: string }
  | { kind: "known-job"; state: "learned" | "used"; job: string; name: string; why?: string }
  | { kind: "computer"; state: ComputerUnavailable | "lost" | "stopped" | "interrupted" | "failed"; name: string; why?: string }
  | { kind: "answered-for-you"; peer: BotRef };
