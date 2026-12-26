import { RuntimeCoordinator } from "./runtime-coordinator.ts";
import type { StoppedBy } from "../../packages/shared/bot-work.ts";
import type { PassedOnMessage } from "../../packages/shared/wire.ts";
import type { WorkOrigin } from "./peer-provenance.ts";
import type { LegacyThreadResolver } from "./runtime/import-legacy.ts";
import type { OutputSchema } from "./runtime/output.ts";
import type { Assignment, AwayState, Change, EnvelopeNames, Helper, JobFile, JobFolder, Level, Limits, Mode, Origin, Outcome, Owner, Reply, Requester, StatusView, TurnEvidence } from "./runtime/types.ts";

export type { LegacyThreadResolver };

export type HandoffStatus = "source" | "queued" | "running" | "waiting" | "resume" | "completed" | "failed" | "cancelled";

export interface HandoffView {
  id: string;
  rootId: string;
  parentId?: string;
  threadId: string;
  botId: string;
  job: boolean;
  requester: Requester;
  runsOnDevice?: string;
  title?: string;
  redoOf?: string;
  text: string;
  createdAt: number;
  status: HandoffStatus;
  result: string;
  reported: boolean;
  executions: number;
  startedAt?: number;
  lastProgressAt?: number;
  approvalGranted: boolean;
  origin?: WorkOrigin;
  passedOn?: PassedOnMessage[];
  restarts: number;
  restart?: "rerun" | "cut" | "teammates";
  /** work: do it; consult: answer, act on nothing; notify: one-way. */
  mode: Mode;
  /** resume: the requester is woken; poll: it reads its inbox; none: nothing comes back. */
  reply: Reply;
  level: Level;
  outcome?: Outcome;
  outcomeDetail?: string;
  stoppedBy?: StoppedBy;
  helpers: { threadId: string; title: string }[];
  unfinishedNewsIds: string[];
  folder?: JobFolder;
  question?: string;
  /** Parked at Full access on a question its requester answers, not the person (`Assignment.decide`). */
  decide?: true;
  answer?: string;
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
  /** The host's stall watchdog stopped the turn before it had an
   * outcome: it failed as `stalled`, not as a provider error. */
  stalled?: boolean;
  hostError?: boolean;
}

export interface HandoffOpener {
  requester: Requester;
  origin: Origin;
}

export interface HandoffOptions {
  title?: string;
  mode?: Mode;
  reply?: Reply;
  approvalGranted?: boolean;
  redoOf?: string;
  folder?: JobFolder;
  passedOn?: PassedOnMessage[];
  doneWhen?: string;
  expecting?: boolean;
  outputSchema?: OutputSchema;
  files?: JobFile[];
}

export interface JobFromAway extends Pick<HandoffOptions, "title" | "redoOf" | "passedOn" | "doneWhen" | "expecting" | "outputSchema" | "files"> {
  id: string;
  text: string;
  mode: Mode;
  reply: Reply;
  origin: Origin;
  from: { botId: string; threadId: string; device: string; level: Level };
}

export type ConversationAddress = Pick<HandoffView, "threadId" | "botId">;

/** `restartNote` already leads `text`. */
export interface ComposedTurn {
  text: string;
  note: string;
  restartNote: string;
  turn: "first" | "resume" | "rerun" | "answered" | "continued";
}

export interface LiveHandoffEdge {
  sourceBotId: string;
  targetBotId: string;
  state: "queued" | "running";
  threadId: string;
}

/** Every method may throw; the runtime logs a throw and reads it as "not now". */
export interface CoordinatorHost {
  /** Recheck addresses and route permission immediately before every dispatch. */
  validate(node: HandoffView, parent?: HandoffView): string | undefined;
  busy(node: HandoffView): boolean;
  /** Why a busy node waits, in words for the record. */
  holdReason?(node: HandoffView): string;
  /** For a root this is the person's own conversation continuing: person-visible, never internal. */
  run(node: HandoffView, resumed: boolean, signal: AbortSignal, composed: ComposedTurn): Promise<HostTurnResult>;
  report(child: HandoffView, parent?: HandoffView): void;
  changed(nodes: readonly HandoffView[]): void;
  names(node: HandoffView, parent?: HandoffView): EnvelopeNames;
  /** `restored` shows the question again only if the first showing never happened; a root parked on its own cards shows nothing more. */
  park(node: HandoffView, question: string, restored?: boolean): void;
  /** The level the target thread will really run with, so the envelope states the truth, and, when that came down a Chief's
   * chain, the Chief conversation's level; `source` is the requester's node, whose parents lead up the chain. */
  levelOf(target: ConversationAddress, source?: HandoffView): { level: Level; chief?: Level; driverKind?: string };
  chiefOf(address: ConversationAddress): boolean;
  /** What the cut turn already did outward (sent, posted, paid): a turn that acted outward is not run again. */
  outward?(node: HandoffView): string[];
  /** What the cut turn already did, as short lines, so its rerun carries on instead of starting over. */
  progress?(node: HandoffView): string[];
  lostHelperText?(thread: { threadId: string; title: string }): string | undefined;
  answered?(node: HandoffView, helpers: readonly Helper[]): { files: JobFile[]; note?: string };
  stopHelpers?(node: HandoffView, threadIds: readonly string[]): void;
  /** Whether `joiner`'s requester may read the answer `first` gives its own (the same people see both conversations),
   * so the same request from two teammates is answered once. Absent: never. */
  shareAnswer?(first: HandoffView, joiner: HandoffView): boolean;
  /** One word from a small model about a teammate's reply (runtime/status-reply.ts), on `requesterBotId`'s own engine: the
   * requester's turn is what the answer may save, and the teammate's engine is busy with the teammate's work. Absent,
   * undefined or a throw: the requester wakes. */
  statusReply?(requesterBotId: string, prompt: string, signal: AbortSignal): Promise<string | undefined>;
}

export interface Coordinator {
  node(id: string): HandoffView | undefined;
  has(id: string): boolean;
  all(): HandoffView[];
  active(): HandoffView[];
  children(id: string): HandoffView[];
  /** A generation with no root is refused; throws an Error whose message is the typed refusal shown to the model. */
  enqueue(source: ConversationAddress, generation: string, parentId: string | undefined, target: ConversationAddress & { device?: string }, text: string,
    options?: HandoffOptions): HandoffView;
  admit(target: ConversationAddress, job: JobFromAway): HandoffView;
  change(id: string, change: Pick<Change, "id" | "text" | "files" | "passedOn">, inTurn?: boolean): boolean;
  changeNotRead(id: string, changeId: string): void;
  changeNote(id: string, change: Pick<Change, "text" | "passedOn" | "asked">): string;
  hasChange(id: string, changeId: string): boolean;
  worksIn(id: string, cwd: string): void;
  answerFromOtherChat(id: string, text: string): boolean;
  away(): Assignment[];
  mirror(id: string, state: AwayState): Promise<void>;
  awayState(id: string): AwayState | undefined;
  changeTold(id: string, changeId: string): void;
  stopTold(id: string, there?: AwayState): void;
  status(id: string): StatusView | undefined;
  takeReport(id: string): string | undefined;
  submitOutput(id: string, json: string): string | undefined;
  /** Every assignment this conversation was given that was open at `since` or began after, with all handed out under it; rows oldest first. */
  job(threadId: string, since: number, botId?: string): { scopes: string[]; rows: Assignment[] };
  /** Undelivered inbox items for a polling requester, marked delivered. */
  poll(owner: Owner): { items: StatusView["inbox"]; assignments: HandoffView[] };
  deliveredInTurn(ids: readonly string[]): void;
  /** Non-terminal work the conversation in this thread is waiting on. */
  outstandingFor(threadId: string): HandoffView[];
  beginTurn(req: BeginTurnRequest): HandoffView;
  endTurn(id: string, result: HostTurnResult): void;
  answerNode(id: string, text: string): boolean;
  parkedDirect(threadId: string): HandoffView | undefined;
  /** A newer card replaced `from`: work parked on it in this conversation waits on `to`. */
  followCard(threadId: string, from: string, to: string): void;
  /** Nothing can answer what this parked work waits on any more: it ends, and whoever waits on it hears why. */
  releaseParked(id: string, reason: string): void;
  prune(before: number): number;
  cancelDirect(threadId: string, reason?: string): void;
  cancelAssignment(id: string, reason: string, by: StoppedBy, byItsRequester: boolean): void;
  restartAssignment(id: string, note: string): boolean;
  activeDirect(threadId: string): boolean;
  worksForBot(threadId: string): boolean;
  /** Direct conversations whose turn waits on teammates: an open handoff it made that owes a reply, or a root parked to resume with no question for the person. */
  awaitingTeammateThreads(): Set<string>;
  waitForHelper(id: string, thread: { threadId: string; title: string }): boolean;
  helperNotStarted(id: string, threadId: string): void;
  helperResult(threadId: string, result: { id: string; text: string; files?: JobFile[] }): boolean;
  liveEdges(): LiveHandoffEdge[];
  /** The conversation stopped: its work and everything that work handed out end, and nothing resumes it. */
  stopAwaitingDirect(threadId: string, reason?: string): void;
  stopFromTurn(threadId: string, turnId: string): HandoffView[];
  /** The next start goes on with this thread's turn, so a shutdown's "cut" line would be false. */
  continuesAfterRestart(threadId: string): boolean;
  tick(): void;
  /** How soon the next tick() matters (Runtime.pace). */
  pace(): "busy" | "parked" | "idle";
  close(): void;
  /** What the turn this thread is running waits for, for the record. */
  held(threadId: string, why: string): void;
  awaitingAnswer(threadId: string): boolean;
}

export interface CoordinatorOptions {
  dataDir: string;
  host: CoordinatorHost;
  now?: () => number;
  runtimeLimits?: Partial<Limits>;
  log?: (line: string) => void;
  legacyThreads?: LegacyThreadResolver;
  /** After every write to the assignment store, so a host that ticks only when work is due can tick again. */
  wrote?: () => void;
}

export function createCoordinator(options: CoordinatorOptions): Coordinator {
  return new RuntimeCoordinator(options);
}
