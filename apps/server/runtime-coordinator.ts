import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import type { BeginTurnRequest, Coordinator, CoordinatorHost, CoordinatorOptions, HandoffOptions, HandoffView, HostTurnResult, JobFromAway, LiveHandoffEdge, ConversationAddress } from "./coordinator.ts";
import type { StoppedBy } from "../../packages/shared/bot-work.ts";
import type { WorkOrigin } from "./peer-provenance.ts";
import { composeChange, composeEnded, composeHelperResults, composeHelperToTell, composeOpen, composeOpenHelper, composeQuestion, composeReport, composeResume, composeRootTurn, continuationLine, envelopeNote } from "./runtime/envelope.ts";
import { PARENT_NOT_ACTIVE, Runtime } from "./runtime/runtime.ts";
import { importLegacyDelegations, importLegacyHandoffs, type LegacyThreadResolver } from "./runtime/import-legacy.ts";
import { checkOutput } from "./runtime/output-check.ts";
import { NOT_ASKED_FOR_OUTPUT, OUTPUT_CORRECTIONS, OWED_OUTPUT_NOTE } from "./runtime/output.ts";
import { openRuntimeStore, type RuntimeStore } from "./runtime/store.ts";
import { personOnly, requesterDecides } from "./runtime/questions.ts";
import { isStatusOnly, mayBeStatusOnly, statusReplyPrompt } from "./runtime/status-reply.ts";
import { awaited, childrenSince, hasNews, helperResults, helping, isJob, isTerminal, path } from "./runtime/tree.ts";
import type { Assignment, AwayState, Change, EndResult, JobFile, Origin, Owner, Reply, Requester, RunInput, RunResult, StatusView, TurnRunner } from "./runtime/types.ts";
import { sameRequest } from "./same-request.ts";

const WRONG_CONVERSATION = "The handoff belongs to a different conversation";
const personSaid = (a: Assignment) => JSON.stringify((a.passedOn ?? []).map(({ text }) => text));
/** A stop with no other cause is the person's own. */
const STOPPED_BY_USER = "Stopped by user";
/** How long a person's stop holds against the same request coming back. */
const STOP_MEMORY_MS = 24 * 60 * 60_000;
const STOPPED_AGAIN = "The person stopped this bot's work on this request. It isn't handed out again until the person asks again: tell them what you still wanted done, and don't send it another way.";
/** The person's request a tree traces to, as one key: their own words, harness-quoted. Empty when no person's line started it. */
const requestKey = (root: Assignment): string => root.origin.kind === "person" ? (root.origin.quote ?? "").replace(/\s+/g, " ").trim().toLowerCase() : "";

const BRIEF_MAX = 12_000;
const NEEDS_INPUT = /^needs input:/i;

const PRUNE_AFTER_MS = 30 * 24 * 60 * 60_000;
const PRUNE_EVERY_MS = 24 * 60 * 60_000;

const address = (a: Assignment): ConversationAddress => ({ threadId: a.assignee.destination.threadId, botId: a.assignee.botId });

const sameConversation = (a: Assignment, source: ConversationAddress): boolean =>
  a.assignee.destination.threadId === source.threadId && a.assignee.botId === source.botId;

function legacyOrigin(origin: Origin): WorkOrigin | undefined {
  if (origin.kind !== "person") return { kind: "outside" };
  return origin.quote ? { kind: "user", request: origin.quote } : undefined;
}

const hostFirstTurn = (a: Assignment): boolean => !isJob(a) && a.status === "running" && a.executions === 1;

function runtimeOrigin(origin: WorkOrigin | undefined, source: ConversationAddress): Origin {
  return origin?.kind === "user"
    ? { kind: "person", source: "chat", ref: source.threadId, quote: origin.request }
    : { kind: "outside", source: "chat", ref: source.threadId };
}


/** The question a reply ends on: its last line starts with NEEDS INPUT:, or the line before a closing `Default:` line. */
export function needsInputQuestion(text: string): string | undefined {
  const lines = text.split(/\r?\n/);
  const filled = (from: number) => { let at = from; while (at >= 0 && lines[at]!.trim() === "") at -= 1; return at; };
  const last = filled(lines.length - 1);
  if (last < 0) return undefined;
  const at = /^default:/i.test(lines[last]!.trim()) ? filled(last - 1) : last;
  const line = at < 0 ? "" : lines[at]!.trim();
  if (!NEEDS_INPUT.test(line)) return undefined;
  const question = [line.slice("NEEDS INPUT:".length), ...lines.slice(at + 1)].join("\n").trim();
  return question || undefined;
}

export function view(a: Assignment): HandoffView {
  const status: HandoffView["status"] = hostFirstTurn(a) ? "source" : a.status === "needs_input" ? "waiting" : a.status;
  const node: HandoffView = {
    id: a.id, rootId: a.rootId, threadId: a.assignee.destination.threadId, botId: a.assignee.botId, job: isJob(a), requester: a.requester,
    text: a.brief, createdAt: a.createdAt, status, result: a.result, reported: a.reportedAt !== undefined, executions: a.executions,
    lastProgressAt: a.lastActivityAt, approvalGranted: a.approved ?? false, restarts: a.restarts,
    mode: a.mode, reply: a.reply, level: a.level, helpers: helping(a).map(({ threadId, title }) => ({ threadId, title })),
    unfinishedNewsIds: [...(a.changes ?? []).filter(change => !change.read), ...helperResults(a)].map(({ id }) => id),
  };
  if (a.assignee.device !== undefined) node.runsOnDevice = a.assignee.device;
  if (a.title !== undefined) node.title = a.title;
  if (a.redoOf !== undefined) node.redoOf = a.redoOf;
  if (a.folder !== undefined) node.folder = a.folder;
  if (a.stoppedBy !== undefined) node.stoppedBy = a.stoppedBy;
  if (a.outcome !== undefined) node.outcome = a.outcome;
  if (a.outcomeDetail !== undefined) node.outcomeDetail = a.outcomeDetail;
  if (a.question !== undefined) node.question = a.question;
  if (a.decide !== undefined) node.decide = a.decide;
  if (a.answer !== undefined) node.answer = a.answer;
  if (a.cards !== undefined) node.cards = a.cards;
  if (a.continuation !== undefined) node.continuation = { ...a.continuation };
  if (a.goalRunId !== undefined) node.goalRunId = a.goalRunId;
  if (a.parentId !== undefined) node.parentId = a.parentId;
  if (a.startedAt !== undefined) node.startedAt = a.startedAt;
  const origin = legacyOrigin(a.origin);
  if (origin) node.origin = origin;
  if (a.passedOn !== undefined) node.passedOn = a.passedOn;
  if (a.restart !== undefined) node.restart = a.restart;
  return node;
}

function announcingWrites(store: RuntimeStore, wrote: () => void): RuntimeStore {
  const announced = <A extends unknown[], R>(write: (...args: A) => R) => (...args: A): R => {
    const result = write(...args);
    wrote();
    return result;
  };
  return { ...store, insert: announced(store.insert), update: announced(store.update), addInbox: announced(store.addInbox),
    markDelivered: announced(store.markDelivered), prune: announced(store.prune) };
}

/** How often a request that joined another looks at it. */
const JOIN_POLL_MS = 1_000;
const JOINED_NOTE = "Another bot asked this a moment ago, so it was answered once, for both of you:";

export class RuntimeCoordinator implements Coordinator {
  private readonly host: CoordinatorHost;
  private readonly store: RuntimeStore;
  private readonly runtime: Runtime;
  private readonly legacyFile: string | undefined;
  private readonly legacyDir: string | undefined;
  private readonly legacyThreads: LegacyThreadResolver | undefined;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  /** The person's stops, remembered: which bots' work on which request they stopped, and when. */
  private readonly stops: Array<{ at: number; request: string; bots: Set<string> }> = [];
  private opened = false;
  private prunedAt: number | undefined;

  constructor(options: CoordinatorOptions) {
    this.host = options.host;
    this.legacyDir = options.dataDir === ":memory:" ? undefined : options.dataDir;
    this.legacyFile = this.legacyDir === undefined ? undefined : join(this.legacyDir, "room-handoffs.json");
    this.legacyThreads = options.legacyThreads;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((line) => console.error("coordinator:", line));
    const store = openRuntimeStore(options.dataDir === ":memory:" ? ":memory:" : join(options.dataDir, "runtime.db"));
    this.store = options.wrote ? announcingWrites(store, options.wrote) : store;
    this.runtime = new Runtime(this.store, this.runner(), {
      clock: { now: () => this.now(), monotonic: () => performance.now() },
      ...(options.runtimeLimits ? { limits: options.runtimeLimits } : {}),
      ...(options.log ? { log: options.log } : {}),
    });
  }

  /** Not at construction: reconciling calls the host, which is still initialising then. */
  private ready(): void {
    if (this.opened) return;
    this.opened = true;
    if (this.legacyFile) {
      try {
        const imported = importLegacyHandoffs(this.store, this.legacyFile, this.now());
        if (imported) this.log(`imported ${imported} room-handoff rows from ${this.legacyFile}`);
      } catch (error) {
        this.log(`room-handoffs.json not imported: ${String(error)}`);
      }
    }
    if (this.legacyDir) {
      try {
        const imported = importLegacyDelegations(this.store, this.legacyDir, this.now(),
          { log: this.log, ...(this.legacyThreads ? { threads: this.legacyThreads } : {}) });
        if (imported) this.log(`imported ${imported} delegation-ledger rows from ${this.legacyDir}`);
      } catch (error) {
        this.log(`delegations.json not imported: ${String(error)}`);
      }
    }
    this.runtime.open();
  }

  node(id: string): HandoffView | undefined {
    this.ready();
    const a = this.store.get(id);
    return a && view(a);
  }

  has(id: string): boolean {
    this.ready();
    return this.store.get(id) !== undefined;
  }

  all(): HandoffView[] {
    this.ready();
    return this.store.all().map(view);
  }

  active(): HandoffView[] {
    this.ready();
    return this.live().map(row => view(row));
  }

  children(id: string): HandoffView[] {
    this.ready();
    return this.store.children(id).map(view);
  }

  enqueue(source: ConversationAddress, generation: string, parentId: string | undefined, target: ConversationAddress & { device?: string }, text: string,
    options: HandoffOptions = {}): HandoffView {
    this.ready();
    const { approvalGranted = false } = options;
    const mode = options.mode ?? "work";
    const parent = parentId ? this.store.get(parentId) : this.store.get(generation);
    if (!parent || parent.status !== "running") throw new Error(PARENT_NOT_ACTIVE);
    if (!sameConversation(parent, source)) throw new Error(WRONG_CONVERSATION);
    const root = path(this.store, parent)[0]!;
    if (this.stoppedFor(root, target.botId)) throw new Error(STOPPED_AGAIN);
    const wanted: Reply = mode === "notify" ? "none" : options.reply ?? "resume";
    const reply: Reply = wanted === "none" ? "none" : root.reply === "poll" ? "poll" : wanted;
    const requester: Requester = { kind: "bot_turn", botId: parent.assignee.botId, threadId: parent.assignee.destination.threadId,
      chief: this.host.chiefOf(address(parent)), ...(parent.id === root.id && root.requester.runId !== undefined ? { runId: root.requester.runId } : {}) };
    const level = this.host.levelOf(target, view(parent));
    const result = this.runtime.enqueue({
      parentId: parent.id,
      origin: parent.origin,
      requester,
      assignee: { botId: target.botId, destination: { kind: "standing_thread", threadId: target.threadId }, ...(target.device ? { device: target.device } : {}) },
      mode, reply, brief: text,
      ...(options.title ? { title: options.title } : {}),
      ...(options.redoOf ? { redoOf: options.redoOf } : {}),
      ...(options.folder ? { folder: options.folder } : {}),
      ...(options.files?.length ? { files: options.files } : {}),
      ...(options.passedOn ? { passedOn: options.passedOn } : {}),
      ...(options.doneWhen ? { doneWhen: options.doneWhen } : {}),
      ...(options.expecting ? { expecting: true } : {}),
      ...(options.outputSchema ? { outputSchema: options.outputSchema } : {}),
      levels: { own: level.level, ...(level.chief !== undefined ? { chief: level.chief } : {}) },
      ...(level.driverKind !== undefined ? { driverKind: level.driverKind } : {}),
      approved: approvalGranted,
    });
    if (!result.ok) throw new Error(result.reason);
    return view(result.assignment);
  }

  admit(target: ConversationAddress, job: JobFromAway): HandoffView {
    this.ready();
    const { from, text, ...rest } = job;
    const level = this.host.levelOf(target);
    const result = this.runtime.enqueue({
      ...rest, brief: text,
      requester: { kind: "bot_turn", ...from },
      assignee: { botId: target.botId, destination: { kind: "standing_thread", threadId: target.threadId } },
      levels: { own: level.level }, ...(level.driverKind !== undefined ? { driverKind: level.driverKind } : {}),
    });
    if (!result.ok) throw new Error(result.reason);
    return view(result.assignment);
  }

  change(id: string, change: Pick<Change, "id" | "text" | "files" | "passedOn">, inTurn?: boolean): boolean {
    this.ready();
    return this.runtime.change(id, change, inTurn);
  }

  changeNotRead(id: string, changeId: string): void {
    this.ready();
    this.runtime.changeNotRead(id, changeId);
  }

  changeNote(id: string, change: Pick<Change, "text" | "passedOn" | "asked">): string {
    this.ready();
    const a = this.store.get(id)!;
    const parent = a.parentId ? this.store.get(a.parentId) : undefined;
    return composeChange(a, this.host.names(view(a), parent && view(parent)), change);
  }

  hasChange(id: string, changeId: string): boolean {
    this.ready();
    return this.store.get(id)?.changes?.some(change => change.id === changeId) === true;
  }

  worksIn(id: string, cwd: string): void {
    this.ready();
    this.runtime.worksIn(id, cwd);
  }

  answerFromOtherChat(id: string, text: string): boolean {
    this.ready();
    return this.runtime.answerFromOtherChat(id, text);
  }

  away(): Assignment[] {
    this.ready();
    return this.runtime.away();
  }

  async mirror(id: string, state: AwayState): Promise<void> {
    this.ready();
    const a = this.store.get(id);
    const parent = a?.parentId ? this.store.get(a.parentId) : undefined;
    const acknowledged = a && state.status === "completed" && !state.answerFiles?.length && await this.statusOnly(a, parent, "first", { ok: true, text: state.result }, new AbortController().signal);
    const mirror = () => this.runtime.mirror(id, state, acknowledged === true);
    if (state.stoppedBy?.kind === "person") this.rememberingStop(n => n.id === id, mirror); else mirror();
  }

  awayState(id: string): AwayState | undefined {
    this.ready();
    const a = this.store.get(id);
    if (!a) return undefined;
    const { status, outcome, outcomeDetail, stoppedBy, level, startedAt, result, answerFiles, output, question, decide, cards } = a;
    return { status, outcome, outcomeDetail, stoppedBy, level, startedAt, result, answerFiles, output, question, decide, cards, threadId: a.assignee.destination.threadId };
  }

  changeTold(id: string, changeId: string): void {
    this.ready();
    this.runtime.changeTold(id, changeId);
  }

  stopTold(id: string, there?: AwayState): void {
    this.ready();
    this.runtime.stopTold(id, there);
  }

  takeReport(id: string): string | undefined {
    this.ready();
    const a = this.store.get(id);
    const parent = a?.parentId ? this.store.get(a.parentId) : undefined;
    if (!a || !parent || !isTerminal(a)) return undefined;
    const parentView = view(parent);
    this.runtime.delivered([id]);
    return composeReport(this.readable(a, parentView), this.host.names(view(a), parentView));
  }

  status(id: string): StatusView | undefined {
    this.ready();
    return this.runtime.status(id);
  }

  submitOutput(id: string, json: string): string | undefined {
    this.ready();
    const a = this.store.get(id);
    if (!a?.outputSchema || a.status !== "running") return NOT_ASKED_FOR_OUTPUT;
    const checked = checkOutput(a.outputSchema, json);
    if ("problem" in checked) return checked.problem;
    a.output = checked.value;
    this.store.update(a);
    return undefined;
  }

  private owesOutput(id: string): boolean {
    const a = this.store.get(id);
    return a?.outputSchema !== undefined && a.output === undefined;
  }

  private outputCorrections(id: string): number {
    return this.store.events(id).filter(e => e.kind === "continued" && e.detail === `queued: ${OWED_OUTPUT_NOTE}`).length;
  }

  job(threadId: string, since: number, botId?: string): { scopes: string[]; rows: Assignment[] } {
    this.ready();
    const given = new Map<string, Assignment>();
    for (const a of this.store.all({ ownerThreadId: threadId, roots: true, openSince: since })) {
      if (a.assignee.destination.threadId === threadId) given.set(a.id, a);
    }
    if (botId) for (const a of this.store.all({ assignee: { botId, threadId }, openSince: since })) given.set(a.id, a);
    const rows = new Map<string, Assignment>();
    const scopes: string[] = [];
    for (const start of [...given.values()].sort((a, b) => a.createdAt - b.createdAt)) {
      if (rows.has(start.id)) continue;
      scopes.push(start.id);
      const subtree = start.parentId ? this.subtree(start) : this.store.all({ rootId: start.id });
      for (const a of subtree) rows.set(a.id, a);
    }
    return { scopes, rows: [...rows.values()].sort((a, b) => a.createdAt - b.createdAt) };
  }

  private subtree(start: Assignment): Assignment[] {
    const out = [start];
    const seen = new Set([start.id]);
    for (let i = 0; i < out.length; i++) {
      for (const child of this.store.children(out[i]!.id)) if (!seen.has(child.id)) { seen.add(child.id); out.push(child); }
    }
    return out;
  }

  poll(owner: Owner): { items: StatusView["inbox"]; assignments: HandoffView[] } {
    this.ready();
    const polled = this.runtime.poll(owner);
    return { items: polled.items, assignments: polled.assignments.map(a => view(a)) };
  }

  deliveredInTurn(ids: readonly string[]): void {
    this.ready();
    this.runtime.delivered(ids);
  }

  outstandingFor(threadId: string): HandoffView[] {
    this.ready();
    const live = this.live();
    const mine = new Set(live.filter(a => a.assignee.destination.threadId === threadId).map(a => a.id));
    return live.filter(a => a.parentId !== undefined && mine.has(a.parentId) && a.reply !== "none").map(a => view(a));
  }

  beginTurn(req: BeginTurnRequest): HandoffView {
    this.ready();
    const existing = this.store.get(req.id);
    if (existing) return view(existing);
    const { address, opener } = req;
    const row = this.runtime.begin({
      id: req.id,
      origin: opener?.origin ?? runtimeOrigin(req.origin, address),
      requester: opener
        ? { ...opener.requester, botId: opener.requester.botId ?? address.botId, threadId: opener.requester.threadId ?? address.threadId, chief: this.host.chiefOf(address) }
        : { kind: "person", threadId: address.threadId, botId: address.botId, chief: this.host.chiefOf(address) },
      assignee: { botId: address.botId, destination: { kind: "standing_thread", threadId: address.threadId } },
      brief: req.brief.slice(0, BRIEF_MAX),
      level: req.level,
      ...(opener?.requester.kind === "external_runtime" ? { reply: "poll" as const } : {}),
      ...(req.goalRunId ? { goalRunId: req.goalRunId } : {}),
    });
    return view(row);
  }

  endTurn(id: string, result: HostTurnResult): void {
    this.ready();
    const cards = result.cards && result.cards.ids.length > 0 ? result.cards : undefined;
    const end: EndResult = { ok: result.ok, text: result.text, ...(result.evidence ? { evidence: result.evidence } : {}),
      ...(cards ? { needsInput: { question: cards.question, cards: cards.ids } } : {}),
      ...(result.cap ? { continue: { note: result.cap.note, ...(result.cap.handoffPath ? { handoffPath: result.cap.handoffPath } : {}) } } : {}),
      ...(result.stalled ? { stalled: true } : {}), ...(result.hostError ? { hostError: true } : {}) };
    this.runtime.end(id, end);
  }

  answerNode(id: string, text: string): boolean {
    this.ready();
    return this.runtime.answer(id, text);
  }

  followCard(threadId: string, from: string, to: string): void {
    this.ready();
    for (const n of this.live()) if (n.assignee.destination.threadId === threadId && n.cards?.includes(from)) this.runtime.followCard(n.id, from, to);
  }

  /** Nothing can answer what this parked turn waits on any more. */
  releaseParked(id: string, reason: string): void {
    this.ready();
    if (this.store.get(id)?.status === "needs_input") this.runtime.cancel(id, reason);
  }

  parkedDirect(threadId: string): HandoffView | undefined {
    this.ready();
    const a = this.live().find(n => !isJob(n) && n.status === "needs_input" && n.assignee.destination.threadId === threadId);
    return a && view(a);
  }

  prune(before: number): number {
    this.ready();
    return this.runtime.prune(before);
  }

  cancelDirect(threadId: string, reason = "Stopped by user"): void {
    this.ready();
    for (const n of this.live()) if (n.assignee.destination.threadId === threadId) this.runtime.cancel(n.id, reason);
  }

  cancelAssignment(id: string, reason: string, by: StoppedBy, byItsRequester: boolean): void {
    this.ready();
    const stop = () => { if (byItsRequester) this.runtime.withdraw(id, reason, by); else this.runtime.cancel(id, reason, by); };
    if (by.kind === "person") this.rememberingStop(a => a.id === id, stop); else stop();
  }

  restartAssignment(id: string, note: string): boolean {
    this.ready();
    return this.runtime.restart(id, note);
  }

  stopAwaitingDirect(threadId: string, reason = STOPPED_BY_USER): void {
    this.ready();
    if (reason !== STOPPED_BY_USER) return void this.runtime.stopRequester({ threadId }, reason);
    this.rememberingStop(a => a.assignee.destination.threadId === threadId, () => this.runtime.stopRequester({ threadId }, reason));
  }

  stopFromTurn(threadId: string, turnId: string): HandoffView[] {
    this.ready();
    const stopped = this.rememberingStop(a => a.assignee.destination.threadId === threadId, () => this.runtime.stopFromTurn({ threadId }, turnId, STOPPED_BY_USER));
    return stopped.flatMap(id => this.store.get(id) ?? []).map(a => view(a));
  }

  private rememberingStop<T>(which: (a: Assignment) => boolean, stop: () => T): T {
    const stopping = this.live().filter(which);
    const trees = stopping.map(n => ({ root: this.store.get(n.rootId), work: this.subtree(n).filter(a => !isTerminal(a)) }));
    const result = stop();
    for (const { root, work } of trees) if (root) this.rememberStop(root, work);
    return result;
  }

  /** The person's stop, remembered (scoped to that request): the bots whose work on it the stop ended don't take the same
   * request from another bot again, unless the person asked again after the stop. In memory only, for a day. */
  private rememberStop(root: Assignment, work: readonly Assignment[]): void {
    const request = requestKey(root);
    const bots = new Set(work.filter(a => this.store.get(a.id)?.status === "cancelled").map(a => a.assignee.botId));
    const at = this.now();
    while (this.stops.length && at - this.stops[0]!.at > STOP_MEMORY_MS) this.stops.shift();
    if (request && bots.size) this.stops.push({ at, request, bots });
  }

  /** Work for `root`'s request was stopped for `botId`, and this request is not one the person made after that stop. */
  private stoppedFor(root: Assignment, botId: string): boolean {
    const request = requestKey(root);
    return request !== "" && this.stops.some(stop => stop.request === request && stop.bots.has(botId) && root.createdAt <= stop.at && this.now() - stop.at <= STOP_MEMORY_MS);
  }

  activeDirect(threadId: string): boolean {
    this.ready();
    return this.live().some(n => n.assignee.destination.threadId === threadId);
  }

  worksForBot(threadId: string): boolean {
    this.ready();
    return this.live().some(n => {
      if (n.assignee.destination.threadId !== threadId) return false;
      const parent = n.parentId ? this.store.get(n.parentId) : undefined;
      return n.requester.device !== undefined || (parent !== undefined && !isTerminal(parent));
    });
  }

  awaitingTeammateThreads(): Set<string> {
    this.ready();
    const threads = new Set<string>();
    for (const n of this.live()) {
      const parent = n.parentId && n.reply !== "none" ? this.store.get(n.parentId) : undefined;
      if (parent && !isTerminal(parent)) threads.add(parent.assignee.destination.threadId);
      const root = view(n);
      if (!root.job && (root.status === "resume" || (root.status === "waiting" && root.question === undefined && !root.cards?.length))) {
        threads.add(root.threadId);
      }
    }
    return threads;
  }

  liveEdges(): LiveHandoffEdge[] {
    this.ready();
    return this.runtime.liveEdges().map(edge => ({
      sourceBotId: edge.sourceBotId, targetBotId: edge.targetBotId, state: edge.state === "queued" ? "queued" : "running",
      threadId: edge.threadId,
    }));
  }

  continuesAfterRestart(threadId: string): boolean {
    this.ready();
    return this.live().some(n => n.assignee.destination.threadId === threadId && (
      (n.status === "running" && (n.restart !== "rerun" || childrenSince(this.store, n).length > 0)) ||
      ((n.status === "queued" || n.status === "resume") && n.restart === "rerun")));
  }

  tick(): void {
    this.ready();
    this.pruneDaily();
    this.runtime.tick();
  }

  pace(): "busy" | "parked" | "idle" {
    this.ready();
    return this.runtime.pace();
  }

  private pruneDaily(): void {
    const now = this.now();
    if (this.prunedAt !== undefined && now - this.prunedAt < PRUNE_EVERY_MS) return;
    this.prunedAt = now;
    try {
      const removed = this.runtime.prune(now - PRUNE_AFTER_MS);
      if (removed > 0) this.log(`pruned ${removed} assignment rows of trees that finished more than 30 days ago`);
    } catch (error) {
      this.log(`prune failed: ${String(error)}`);
    }
  }

  close(): void {
    this.runtime.close();
  }

  held(threadId: string, why: string): void {
    this.ready();
    for (const n of this.live()) if (n.status === "running" && n.assignee.destination.threadId === threadId) this.runtime.held(n.id, why);
  }

  awaitingAnswer(threadId: string): boolean {
    this.ready();
    return this.parkedIn(threadId) !== undefined;
  }

  private runner(): TurnRunner {
    const host = this.host;
    return {
      validate: (a, parent) => host.validate(view(a), parent && view(parent)),
      canStart: a => {
        const node = view(a);
        return host.busy(node) ? host.holdReason?.(node) ?? false : true;
      },
      run: (a, input, signal) => this.run(a, input, signal),
      park: (a, question, restored) => host.park(view(a), question, restored),
      report: (a, parent) => host.report(view(a), parent && view(parent)),
      changed: rows => {
        host.changed(rows.map(view));
      },
      names: (a, parent) => host.names(view(a), parent && view(parent)),
      outward: a => host.outward ? host.outward(view(a)) : [],
      progress: a => host.progress ? host.progress(view(a)) : [],
      lostHelperText: helper => host.lostHelperText?.(helper),
      answered: (a, helpers) => host.answered?.(view(a), helpers) ?? { files: [] },
      stopHelpers: (a, threadIds) => host.stopHelpers?.(view(a), threadIds),
    };
  }

  private async statusOnly(a: Assignment, parent: Assignment | undefined, turn: RunInput["turn"], result: HostTurnResult, signal: AbortSignal): Promise<boolean> {
    if (turn !== "first" || !this.host.statusReply || !mayBeStatusOnly(a, parent, result.text, result.evidence)) return false;
    try {
      return a.requester.botId !== undefined && isStatusOnly(await this.host.statusReply(a.requester.botId, statusReplyPrompt(a.brief, result.text), signal));
    } catch (error) {
      this.log(`status reply check failed: ${String(error)}`);
      return false;
    }
  }

  private async run(a: Assignment, input: RunInput, signal: AbortSignal): Promise<RunResult> {
    const first = input.turn === "first" || input.turn === "rerun" ? this.answeredElsewhere(a) : undefined;
    const answer = first ? await this.joinAnswer(a, first.id, signal) : undefined;
    if (answer) return answer;
    const parent = a.parentId ? this.store.get(a.parentId) : undefined;
    const node = view(a);
    const resumed = input.turn === "resume";
    const settled = input.settled ?? [];
    const asked = input.asked ?? [];
    const root = !isJob(a);
    const names = this.host.names(node, parent && view(parent));
    const working = input.helpers?.open ?? [], changed = (input.changes?.length ?? 0) > 0;
    const fromHelpers = composeHelperResults(a, names, input.helpers?.results ?? []);
    const news = [...(input.changes ?? []).map(change => composeChange(a, names, change)), ...(changed && working.length ? [working.map(composeHelperToTell).join("\n")] : []), ...(fromHelpers ? [fromHelpers] : [])];
    const ended = settled.map(child => composeEnded(child, this.host.names(view(child), node)));
    const questions = asked.map(child => composeQuestion(this.readable(child, node), this.host.names(view(child), node)));
    const again = resumed && input.continuation ? `${continuationLine(input.continuation)}\n` : "";
    const body = resumed
      ? again + composeResume(a, names,
        [...(news.length ? [news.join("\n\n")] : []), ...ended],
        questions,
        [...awaited(this.store.children(a.id)).filter(child => !isTerminal(child) && !asked.some(one => one.id === child.id))
          .map(child => composeOpen(child, this.host.names(view(child), node))), ...(changed ? [] : working.map(composeOpenHelper))], changed && working.length > 0)
      : root
        ? composeRootTurn(a, { turn: input.turn === "resume" ? "first" : input.turn, restartNote: "", ...(input.answer !== undefined ? { answer: input.answer } : {}),
          ...(input.continuation ? { continuation: input.continuation } : {}) })
        : input.continuation ? `${continuationLine(input.continuation)}\n${input.envelope}` : input.envelope;
    const alongside = resumed ? "" : [...news, ...ended, ...questions].map(one => `\n\n${one}`).join("");
    const note = resumed || root ? body : envelopeNote(body);
    const evidence = (result: HostTurnResult) => result.evidence ? { evidence: result.evidence } : {};
    const result = await this.host.run(node, resumed, signal,
      { text: `${input.restartNote}${body}${alongside}`, note: `${input.restartNote}${note}${alongside}`, restartNote: input.restartNote, turn: input.turn });
    if (signal.aborted) return { kind: "failed", outcome: "stopped", text: result.text };
    if (result.cap) return { kind: "continue", text: result.text, note: result.cap.note, ...(result.cap.handoffPath ? { handoffPath: result.cap.handoffPath } : {}), ...evidence(result) };
    if (result.cards) return { kind: "needs_input", question: result.cards.question, cards: result.cards.ids, ...evidence(result) };
    if (!result.ok) return { kind: "failed", outcome: result.stalled ? "stalled" : result.hostError ? "host_error" : "provider_error", text: result.text, ...evidence(result) };
    const question = root ? undefined : needsInputQuestion(result.text);
    const goesOn = question === undefined && this.awaitsHelpers(a.id);
    if (question === undefined && !goesOn && this.owesOutput(a.id)) {
      return this.outputCorrections(a.id) < OUTPUT_CORRECTIONS
        ? { kind: "continue", text: result.text, note: OWED_OUTPUT_NOTE, ...evidence(result) }
        : { kind: "failed", outcome: "no_output", text: result.text, ...evidence(result) };
    }
    if (question === undefined) return { kind: "completed", text: result.text, ...(!goesOn && await this.statusOnly(a, parent, input.turn, result, signal) ? { statusOnly: true } : {}), ...evidence(result) };
    const decide = requesterDecides(a) && !personOnly(question);
    return { kind: "needs_input", question, ...(decide ? { decide: true as const } : {}), ...evidence(result) };
  }

  private awaitsHelpers(id: string): boolean {
    const a = this.store.get(id);
    return a !== undefined && (helping(a).length > 0 || hasNews(a));
  }

  waitForHelper(id: string, thread: { threadId: string; title: string }): boolean {
    this.ready();
    return this.runtime.waitForHelper(id, thread);
  }

  helperNotStarted(id: string, threadId: string): void {
    this.ready();
    this.runtime.helperNotStarted(id, threadId);
  }

  helperResult(threadId: string, result: { id: string; text: string; files?: JobFile[] }): boolean {
    this.ready();
    return this.runtime.helperResult(threadId, result);
  }

  private live(): Assignment[] {
    return this.store.all({ nonTerminal: true });
  }

  /** The same request to the same bot from another requester (same words, mode, approval level and finish line), asked
   * earlier and still being answered when this one was asked, whose answer this one's requester may read
   * (host.shareAnswer): two teammates asking the same thing at the same time get one answer. An answer from before this
   * request was asked is never reused, as things may have changed since. A request
   * still to be answered in this one's conversation could only go on after it, so it is not joined. */
  private answeredElsewhere(a: Assignment): Assignment | undefined {
    const share = this.host.shareAnswer;
    if (!share || !a.parentId || a.mode === "notify" || a.redoOf || a.outputSchema) return undefined;
    const mine = view(a);
    // In the order they were asked, each still open when this one was asked.
    const rows = this.store.all({ openSince: a.createdAt });
    const at = rows.findIndex(o => o.id === a.id);
    return rows.slice(0, Math.max(at, 0))
      .filter(o => o.parentId !== undefined && o.parentId !== a.parentId && !o.redoOf && o.mode === a.mode
        && o.level === a.level && o.doneWhen === a.doneWhen && isDeepStrictEqual(o.folder, a.folder)
        && o.assignee.botId === a.assignee.botId
        && (o.status === "completed" || (!isTerminal(o) && o.assignee.destination.threadId !== a.assignee.destination.threadId))
        && sameRequest(o.brief, a.brief) && personSaid(o) === personSaid(a))
      .find(o => share(view(o), mine));
  }

  private async joinAnswer(a: Assignment, firstId: string, signal: AbortSignal): Promise<RunResult | undefined> {
    this.log(`${a.id} joins ${firstId}: the same request to ${a.assignee.botId}`);
    // One listener for the whole wait, however long the first takes.
    const stopped = new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
    for (;;) {
      if (signal.aborted) return { kind: "failed", outcome: "stopped", text: "" };
      const first = this.store.get(firstId);
      if (first?.status === "completed" && !first.answerFiles) return { kind: "completed", text: `${JOINED_NOTE}\n${first.result.replace(`${JOINED_NOTE}\n`, "")}` };
      if (!first || isTerminal(first)) return undefined;
      await Promise.race([stopped, new Promise<void>(resolve => setTimeout(resolve, JOIN_POLL_MS))]);
    }
  }

  private parkedIn(threadId: string): Assignment | undefined {
    return this.live().find(n => n.status === "needs_input" && n.assignee.destination.threadId === threadId);
  }

  /** A route or membership that no longer admits the child withholds its words; only the reason travels. */
  private readable(child: Assignment, parentView: HandoffView): Assignment {
    const problem = this.host.validate(view(child), parentView);
    if (!problem) return child;
    const { question: _question, output: _output, ...rest } = child;
    return { ...rest, result: `${child.question === undefined ? "Result" : "Question"} withheld: ${problem}` };
  }

}
