import type { RuntimeEvent } from "../../../packages/shared/runtime-events.ts";
import type { ConnectedReads, ReadSession } from "../connected-reads.ts";
import type { DecisionRow } from "../decision-log.ts";
import type { ProviderAdapter } from "../contracts.ts";
import { createLookFence, LOOK_PARTS, LOOK_TOOLS } from "../check-in/look-fence.ts";
import { createLookNotes } from "../check-in/look-notes.ts";
import { createReadAndDraft, READ_AND_DRAFT_PARTS, READ_AND_DRAFT_TOOLS } from "../read-and-draft.ts";
import type { RoutineManager, RoutineRun } from "../routines.ts";
import type { Store } from "../store.ts";
import { proactiveOwner } from "./proactive-owner.ts";
import { createRoutineChecks } from "./routine-checks.ts";
import { listChanged } from "../list-changes.ts";
import { recordMemoryChange } from "../memory-journal.ts";
import { readMemoryTopic, writeMemoryTopic } from "../workspace.ts";
import { createProactivePrefs, PROACTIVE_TOPIC } from "./proactive-prefs.ts";
import { COMMITMENTS_TOPIC, createCommitments, parseCommitments, type Commitment } from "./commitments.ts";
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
  appName(app: string): string;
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
      listChanged("check-in");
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
  const adapter = (instanceId: string) => deps.registry.get(instanceId)?.adapter;
  const drafts = createReadAndDraft({
    runFor: (threadId) => deps.routines()?.runForThread(threadId) ?? null,
    adapter, stale: deps.stale, decide: deps.decide, release: deps.release,
    mayDraft: checks.mayDraft, drafted: checks.drafted,
  });
  const looks = createLookNotes();
  const look = createLookFence({ looks, adapter, stale: deps.stale, decide: deps.decide, release: deps.release, appName: deps.appName, bots: () => store.bots });
  const doors = [drafts, look] as const;
  const fence = {
    confines: (threadId: string): boolean => doors.some((door) => door.confines(threadId)),
    answers: (...asked: Parameters<typeof drafts.answers>): boolean => doors.some((door) => door.answers(...asked)),
    refusesRoute: (...asked: Parameters<typeof drafts.refusesRoute>): boolean => doors.some((door) => door.refusesRoute(...asked)),
    refusesAppCall: (...asked: Parameters<typeof drafts.refusesAppCall>): boolean => doors.some((door) => door.refusesAppCall(...asked)),
    claimDraft: (...asked: Parameters<typeof drafts.claimDraft>): boolean => doors.every((door) => door.claimDraft(...asked)),
    refusesConnecting: (...asked: Parameters<typeof drafts.refusesConnecting>): boolean => doors.some((door) => door.refusesConnecting(...asked)),
    refusedEmail: look.refusedEmail,
    noteAnsweredLookRoute: look.noteAnsweredRoute,
    tools: (threadId: string): ReadonlySet<string> => (looks.isLookThread(threadId) ? LOOK_TOOLS : READ_AND_DRAFT_TOOLS),
    parts: (threadId: string): ReadonlySet<string> => (looks.isLookThread(threadId) ? LOOK_PARTS : READ_AND_DRAFT_PARTS),
  };
  const promises = (botId: string): Commitment[] => parseCommitments(readMemoryTopic(botId, COMMITMENTS_TOPIC)).open;
  return { checks, fence, looks, prefs, commitments, promises, reads, ownerReads };
}
