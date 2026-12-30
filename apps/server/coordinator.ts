import type { WorkOrigin } from "./peer-provenance.ts";
import type { Assignment, Level, Limits, Origin, Outcome, Requester, StatusView, TurnEvidence } from "./runtime/types.ts";

export type HandoffStatus = "source" | "queued" | "running" | "waiting" | "resume" | "completed" | "failed" | "cancelled";

export interface HandoffView {
  id: string;
  rootId: string;
  threadId: string;
  botId: string;
  requester: Requester;
  text: string;
  createdAt: number;
  status: HandoffStatus;
  result: string;
  reported: boolean;
  executions: number;
  startedAt?: number;
  lastProgressAt?: number;
  origin?: WorkOrigin;
  restarts: number;
  restart?: "rerun" | "cut" | "teammates";
  outcome?: Outcome;
  outcomeDetail?: string;
  question?: string;
  cards?: string[];
  continuation?: { note: string; handoffPath?: string; count: number };
  goalRunId?: string;
}

export interface BeginTurnRequest {
  id: string;
  address: ConversationAddress;
  brief: string;
  level: Level;
  opener?: HandoffOpener;
  origin?: WorkOrigin;
  goalRunId?: string;
}

/** `cap` continues the same node in place (a step cap, a seat it could not get); `cards` parks it on the person. */
export interface HostTurnResult {
  ok: boolean;
  text: string;
  evidence?: TurnEvidence;
  cap?: { note: string; handoffPath?: string };
  cards?: { question: string; ids: string[] };
  stalled?: boolean;
  hostError?: boolean;
}

export interface HandoffOpener {
  requester: Requester;
  origin: Origin;
}

export type ConversationAddress = Pick<HandoffView, "threadId" | "botId">;

export interface ComposedTurn {
  text: string;
  turn: "first" | "resume" | "rerun" | "answered" | "continued";
}

/** Every method may throw; the runtime logs a throw and reads it as "not now". */
export interface CoordinatorHost {
  /** Recheck addresses and route permission immediately before every dispatch. */
  validate(node: HandoffView): string | undefined;
  busy(node: HandoffView): boolean;
  holdReason?(node: HandoffView): string;
  /** For a root this is the person's own conversation continuing: person-visible, never internal. */
  run(node: HandoffView, signal: AbortSignal, composed: ComposedTurn): Promise<HostTurnResult>;
  report(ended: HandoffView): void;
  changed(nodes: readonly HandoffView[]): void;
  /** What the cut turn already did outward (sent, posted, paid): a turn that acted outward is not run again. */
  outward?(node: HandoffView): string[];
  /** What the cut turn already did, as short lines, so its rerun carries on instead of starting over. */
  progress?(node: HandoffView): string[];
}

export interface Coordinator {
  node(id: string): HandoffView | undefined;
  has(id: string): boolean;
  all(): HandoffView[];
  active(): HandoffView[];
  status(id: string): StatusView | undefined;
  /** Every assignment this conversation was given that was open at `since` or began after, with all handed out under it; rows oldest first. */
  job(threadId: string, since: number, botId?: string): { scopes: string[]; rows: Assignment[] };
  beginTurn(req: BeginTurnRequest): HandoffView;
  endTurn(id: string, result: HostTurnResult): void;
  answerNode(id: string, text: string): boolean;
  parkedDirect(threadId: string): HandoffView | undefined;
  /** A newer card replaced `from`: work parked on it in this conversation waits on `to`. */
  followCard(threadId: string, from: string, to: string): void;
  /** Nothing can answer what this parked work waits on any more: it ends, and whoever waits on it hears why. */
  releaseParked(id: string, reason: string): void;
  prune(before: number): number;
  cancelDirect(threadId: string, reason?: string, runId?: string): void;
  activeDirect(threadId: string): boolean;
  /** The conversation stopped: its work ends, and nothing resumes it. */
  stopAwaitingDirect(threadId: string, reason?: string, reaches?: (work: HandoffView) => boolean): void;
  /** The next start goes on with this thread's turn, so a shutdown's "cut" line would be false. */
  continuesAfterRestart(threadId: string): boolean;
  tick(): void;
  pace(): "busy" | "parked" | "idle";
  close(): void;
  awaitingAnswer(threadId: string): boolean;
}

export interface CoordinatorOptions {
  dataDir: string;
  host: CoordinatorHost;
  now?: () => number;
  runtimeLimits?: Partial<Limits>;
  log?: (line: string) => void;
  /** After every write to the assignment store, so a host that ticks only when work is due can tick again. */
  wrote?: () => void;
}
