import type { RuntimeEvent } from "../../../packages/shared/runtime-events.ts";
import type { ConnectedReads, ReadSession } from "../connected-reads.ts";
import type { DecisionRow } from "../decision-log.ts";
import type { ProviderAdapter } from "../contracts.ts";
import { createReadAndDraft } from "../read-and-draft.ts";
import type { RoutineManager, RoutineRun } from "../routines.ts";
import type { Store } from "../store.ts";
import { proactiveOwner } from "./proactive-owner.ts";
import { createRoutineChecks } from "./routine-checks.ts";
import { recordMemoryChange } from "../memory-journal.ts";
import { readMemoryTopic, writeMemoryTopic } from "../workspace.ts";
import { createProactivePrefs, PROACTIVE_TOPIC } from "./proactive-prefs.ts";
import { COMMITMENTS_TOPIC, createCommitments } from "./commitments.ts";
import { localDate } from "./check-plan.ts";

/** The engines whose every tool use outside a run's allowlist reaches Tako's answerer and is refused there. */
const FENCED_ENGINES = new Set(["claudeAgent"]);

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;

export interface ProactiveDeps {
  store: Store;
  reads: ConnectedReads;
  registry: { get(instanceId: string): { driverKind: string; adapter: ProviderAdapter } | null | undefined };
  dataDir: string;
  routines(): RoutineManager | null;
  timeZone(): string;
  decide(row: Omit<DecisionRow, "at">): void;
  stale(event: RequestOpened): boolean;
  release(threadId: string): void;
}

export function createProactive(deps: ProactiveDeps) {
  const { store, reads } = deps;
  const fenced = (botId: string): boolean => {
    const bot = store.bot(botId);
    return Boolean(bot && FENCED_ENGINES.has(deps.registry.get(bot.modelSelection.instanceId)?.driverKind ?? ""));
  };
  const runs = (): RoutineRun[] => [...(deps.routines()?.listRuns() ?? [])].reverse();
  const owner = () => proactiveOwner(store);
  const ownerReads = async (): Promise<ReadSession | null> => { const bot = owner(); return bot ? reads.open(bot.id) : null; };
  const prefs = createProactivePrefs({
    owner: () => { const bot = owner(); return bot && bot.memoryEnabled !== false ? bot : null; },
    read: (botId) => readMemoryTopic(botId, PROACTIVE_TOPIC),
    write: (botId, before, after, actor) => {
      writeMemoryTopic(botId, PROACTIVE_TOPIC, after);
      recordMemoryChange(botId, { path: `memory/${PROACTIVE_TOPIC}`, actor, via: "proactive", before, after });
    },
  });
  const commitments = createCommitments({
    owner: () => { const bot = owner(); return bot && bot.memoryEnabled !== false ? bot : null; },
    read: (botId) => readMemoryTopic(botId, COMMITMENTS_TOPIC),
    write: (botId, before, after, actor) => {
      writeMemoryTopic(botId, COMMITMENTS_TOPIC, after);
      recordMemoryChange(botId, { path: `memory/${COMMITMENTS_TOPIC}`, actor, via: "proactive", before, after });
    },
    today: () => localDate(Date.now(), deps.timeZone()),
  });
  const checks = createRoutineChecks({ dataDir: deps.dataDir, reads, fenced, runs, timeZone: deps.timeZone });
  const fence = createReadAndDraft({
    runFor: (threadId) => deps.routines()?.runForThread(threadId) ?? null,
    adapter: (instanceId) => deps.registry.get(instanceId)?.adapter,
    stale: deps.stale, decide: deps.decide, release: deps.release,
    mayDraft: checks.mayDraft, drafted: checks.drafted,
  });
  return { checks, fence, prefs, commitments, ownerReads };
}
