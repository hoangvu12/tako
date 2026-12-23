/** What bots do for each other and for themselves, as a client shows it. Every state is set by the server; the words are
 * the client's own. */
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
  at?: { botId: string; threadId: string; messageId: string };
  /** The ended job this one does again. */
  redoOf?: string;
  why?: string;
}

/** WireMessage.jobPart: what a message in the conversation between two bots is to a job. */
export interface WireJobPart { id: string; part: "request" | "change" | "question" | "answer" }

/** WireTask.botJobs: the open jobs this chat asked other bots for. */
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

/** WireTask.commands, for the owner only. */
export interface WireCommand {
  id: string;
  label: string;
  command: string;
  startedAt: number;
  endedAt?: number;
  state: "running" | "done" | "failed" | "stopped";
  canStop: boolean;
}

/** WireMessage.event: what the app itself has to say, not a bot. */
export type WireEvent =
  | { kind: "wait"; for: "computer" | "browser" | "cloud"; state: "waiting" | "done" | "stopped"; ms?: number; why?: string }
  | { kind: "ai"; state: "switched" | "answered-instead" | "still-limited" | "cannot-continue" | "retrying" | "reconnected"; name?: string; until?: number; pickModel?: true; why?: string }
  | { kind: "batch"; done: number; total: number; until?: number; why?: string }
  | { kind: "app"; state: "not-connected" | "added" | "updated" | "removed"; name: string; why?: string }
  | { kind: "routine"; state: "paused" | "stopped" | "done" | "could-not-check" | "checking-again"; name: string; at?: number; why?: string }
  | { kind: "same-name"; name: string; why?: string }
  | { kind: "answered-for-you"; peer: BotRef };
