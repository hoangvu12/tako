import { join } from "node:path";

import type { RuntimeEvent } from "../../../packages/shared/runtime-events.ts";
import type { ConnectedReads, ReadSession } from "../connected-reads.ts";
import type { DecisionRow } from "../decision-log.ts";
import type { ProviderAdapter } from "../contracts.ts";
import { createLookFence, LOOK_PARTS, LOOK_PARTS_WITH_BROWSER, LOOK_TOOLS, LOOK_TOOLS_WITH_BROWSER } from "../check-in/look-fence.ts";
import { createLookNotes } from "../check-in/look-notes.ts";
import { createReadAndDraft, READ_AND_DRAFT_PARTS, READ_AND_DRAFT_TOOLS } from "../read-and-draft.ts";
import type { RoutineManager, RoutineRun } from "../routines.ts";
import type { Store } from "../store.ts";
import { proactiveOwner } from "./proactive-owner.ts";
import { createRoutineChecks } from "./routine-checks.ts";
import { listChanged } from "../list-changes.ts";
import { recordMemoryChange } from "../memory-journal.ts";
import { readMemoryTopic, writeMemoryTopic } from "../workspace.ts";
import type { WishRules } from "../permissions/wish-rules.ts";
import { createProactivePrefs, PROACTIVE_TOPIC } from "./proactive-prefs.ts";
import { toDoBlock } from "../to-do/to-do-lines.ts";
import { createToDoList } from "../to-do/to-do-list.ts";
import { localDate } from "./check-plan.ts";

/** The engines whose every tool use outside a run's allowlist reaches Tako's answerer and is refused there. */
const FENCED_ENGINES = new Set(["claudeAgent"]);

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;

export interface ProactiveDeps {
  store: Store;
  reads: ConnectedReads;
  registry: { get(instanceId: string): { driverKind: string; adapter: ProviderAdapter } | null | undefined };
  dataDir: string;
  wishRules: WishRules;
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
  const toDo = createToDoList({ file: join(deps.dataDir, "to-do.json"), rules: deps.wishRules, changed: () => listChanged("to-do") });
  const promptBlock = (): string => {
    const now = Date.now();
    return [prefs.block(), toDoBlock(toDo.shown(), localDate(now, deps.timeZone()), now)].filter(Boolean).join("\n\n");
  };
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
    refusesOwnStep: look.refusesOwnStep,
    actsUnderRules: (threadId: string): boolean => looks.partOf(threadId) === "main-bot",
    appCallDone: look.appCallDone,
    pressed: look.pressed,
    notPressed: look.notPressed,
    emailDone: look.emailDone,
    refusedEmail: look.refusedEmail,
    noteAnsweredLookRoute: look.noteAnsweredRoute,
    noteStep: look.noteStep,
    tools: (threadId: string): ReadonlySet<string> => (looks.isLookThread(threadId) ? (looks.mayBrowse(threadId) ? LOOK_TOOLS_WITH_BROWSER : LOOK_TOOLS) : READ_AND_DRAFT_TOOLS),
    parts: (threadId: string): ReadonlySet<string> => (looks.isLookThread(threadId) ? (looks.mayBrowse(threadId) ? LOOK_PARTS_WITH_BROWSER : LOOK_PARTS) : READ_AND_DRAFT_PARTS),
  };
  return { checks, fence, looks, prefs, toDo, promptBlock, reads, ownerReads };
}
