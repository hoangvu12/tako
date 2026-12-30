import { join } from "node:path";

import type { BeginTurnRequest, Coordinator, CoordinatorHost, CoordinatorOptions, HandoffView, HostTurnResult, ConversationAddress } from "./coordinator.ts";
import type { WorkOrigin } from "./peer-provenance.ts";
import { composeRootTurn } from "./runtime/envelope.ts";
import { Runtime } from "./runtime/runtime.ts";
import { openRuntimeStore, type RuntimeStore } from "./runtime/store.ts";
import { childrenSince } from "./runtime/tree.ts";
import type { Assignment, EndResult, Origin, RunInput, RunResult, StatusView, TurnRunner } from "./runtime/types.ts";

const STOPPED_BY_USER = "Stopped by user";

const BRIEF_MAX = 12_000;
const NEEDS_INPUT = /^needs input:/i;

const PRUNE_AFTER_MS = 30 * 24 * 60 * 60_000;
const PRUNE_EVERY_MS = 24 * 60 * 60_000;

function legacyOrigin(origin: Origin): WorkOrigin | undefined {
  if (origin.kind !== "person") return { kind: "outside" };
  return origin.quote ? { kind: "user", request: origin.quote } : undefined;
}

const hostFirstTurn = (a: Assignment): boolean => a.status === "running" && a.executions === 1;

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
    id: a.id, rootId: a.rootId, threadId: a.assignee.destination.threadId, botId: a.assignee.botId, requester: a.requester,
    text: a.brief, createdAt: a.createdAt, status, result: a.result, reported: a.reportedAt !== undefined, executions: a.executions,
    lastProgressAt: a.lastActivityAt, restarts: a.restarts,
  };
  if (a.outcome !== undefined) node.outcome = a.outcome;
  if (a.outcomeDetail !== undefined) node.outcomeDetail = a.outcomeDetail;
  if (a.question !== undefined) node.question = a.question;
  if (a.cards !== undefined) node.cards = a.cards;
  if (a.continuation !== undefined) node.continuation = { ...a.continuation };
  if (a.goalRunId !== undefined) node.goalRunId = a.goalRunId;
  if (a.startedAt !== undefined) node.startedAt = a.startedAt;
  const origin = legacyOrigin(a.origin);
  if (origin) node.origin = origin;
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

export class RuntimeCoordinator implements Coordinator {
  private readonly host: CoordinatorHost;
  private readonly store: RuntimeStore;
  private readonly runtime: Runtime;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private opened = false;
  private prunedAt: number | undefined;

  constructor(options: CoordinatorOptions) {
    this.host = options.host;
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

  status(id: string): StatusView | undefined {
    this.ready();
    return this.runtime.status(id);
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

  beginTurn(req: BeginTurnRequest): HandoffView {
    this.ready();
    const existing = this.store.get(req.id);
    if (existing) return view(existing);
    const { address, opener } = req;
    const row = this.runtime.begin({
      id: req.id,
      origin: opener?.origin ?? runtimeOrigin(req.origin, address),
      requester: opener
        ? { ...opener.requester, botId: opener.requester.botId ?? address.botId, threadId: opener.requester.threadId ?? address.threadId }
        : { kind: "person", threadId: address.threadId, botId: address.botId },
      assignee: { botId: address.botId, destination: { kind: "standing_thread", threadId: address.threadId } },
      brief: req.brief.slice(0, BRIEF_MAX),
      level: req.level,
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

  releaseParked(id: string, reason: string): void {
    this.ready();
    if (this.store.get(id)?.status === "needs_input") this.runtime.cancel(id, reason);
  }

  parkedDirect(threadId: string): HandoffView | undefined {
    this.ready();
    const a = this.live().find(n => n.status === "needs_input" && n.assignee.destination.threadId === threadId);
    return a && view(a);
  }

  prune(before: number): number {
    this.ready();
    return this.runtime.prune(before);
  }

  cancelDirect(threadId: string, reason = "Stopped by user", runId?: string): void {
    this.ready();
    for (const n of this.live()) {
      if (n.assignee.destination.threadId !== threadId) continue;
      if (runId === undefined || (n.requester.kind === "routine_run" && n.requester.runId === runId)) this.runtime.cancel(n.id, reason);
    }
  }

  stopAwaitingDirect(threadId: string, reason = STOPPED_BY_USER, reaches: (work: HandoffView) => boolean = () => true): void {
    this.ready();
    this.runtime.stopRequester({ threadId }, reason, (a) => reaches(view(a)));
  }

  activeDirect(threadId: string): boolean {
    this.ready();
    return this.live().some(n => n.assignee.destination.threadId === threadId);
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

  awaitingAnswer(threadId: string): boolean {
    this.ready();
    return this.parkedIn(threadId) !== undefined;
  }

  private runner(): TurnRunner {
    const host = this.host;
    return {
      validate: a => host.validate(view(a)),
      canStart: a => {
        const node = view(a);
        return host.busy(node) ? host.holdReason?.(node) ?? false : true;
      },
      run: (a, input, signal) => this.run(a, input, signal),
      park: () => undefined,
      report: a => host.report(view(a)),
      changed: rows => {
        host.changed(rows.map(view));
      },
      names: a => ({ requester: a.requester.kind, assignee: a.assignee.botId }),
      outward: a => host.outward ? host.outward(view(a)) : [],
      progress: a => host.progress ? host.progress(view(a)) : [],
    };
  }

  private async run(a: Assignment, input: RunInput, signal: AbortSignal): Promise<RunResult> {
    const body = composeRootTurn(a, { turn: input.turn === "resume" ? "first" : input.turn, restartNote: "", ...(input.answer !== undefined ? { answer: input.answer } : {}),
      ...(input.continuation ? { continuation: input.continuation } : {}) });
    const result = await this.host.run(view(a), signal, { text: `${input.restartNote}${body}`, turn: input.turn });
    const evidence = result.evidence ? { evidence: result.evidence } : {};
    if (signal.aborted) return { kind: "failed", outcome: "stopped", text: result.text };
    if (result.cap) return { kind: "continue", text: result.text, note: result.cap.note, ...(result.cap.handoffPath ? { handoffPath: result.cap.handoffPath } : {}), ...evidence };
    if (result.cards) return { kind: "needs_input", question: result.cards.question, cards: result.cards.ids, ...evidence };
    if (!result.ok) return { kind: "failed", outcome: result.stalled ? "stalled" : result.hostError ? "host_error" : "provider_error", text: result.text, ...evidence };
    return { kind: "completed", text: result.text, ...evidence };
  }

  private live(): Assignment[] {
    return this.store.all({ nonTerminal: true });
  }

  private parkedIn(threadId: string): Assignment | undefined {
    return this.live().find(n => n.status === "needs_input" && n.assignee.destination.threadId === threadId);
  }
}
