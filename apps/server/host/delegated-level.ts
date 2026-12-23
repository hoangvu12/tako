// A Chief of Staff's level flows down every hop of the work it hands out, a teammate's teammate too:
// each hand-off resolves the nearest Chief conversation up its chain (docs/approval-levels.md).
import { approvalModeWidens, narrowerApprovalMode, type ApprovalMode } from "../../../packages/shared/approval-mode.ts";
import { delegatedApprovalMode } from "../auto-approve.ts";
import { chiefLevel } from "../chief-level.ts";
import type { HandoffView, ConversationAddress } from "../coordinator.ts";
import { askerCap } from "../runtime/level.ts";
import type { BotRecord, Store } from "../store.ts";
import { openedFrom } from "./opened-from.ts";

export type Hop = Pick<HandoffView, "botId" | "threadId" | "parentId"> & Partial<Pick<HandoffView, "level">>;

export interface DelegatedLevelDeps {
  store: Pick<Store, "bot" | "botByThread" | "projectBotForTask" | "taskByThread" | "appendMessage">;
  // Read lazily: index.ts builds the coordinator after this module.
  node: (id: string) => Hop | undefined;
  active: () => HandoffView[];
  /** The level a conversation hands work on from. */
  sourceLevel: (botId: string, threadId: string) => ApprovalMode;
  /** The level a bot's turn in a thread runs at. */
  turnLevel: (bot: BotRecord, peerInitiated: boolean, threadId: string) => ApprovalMode;
  driverKind: (bot: BotRecord) => string | undefined;
  guestDriven: (threadId: string) => boolean;
  /** Outside lineage inherits nothing (docs/runtime-contract.md §3). */
  handsNoLevel: (threadId: string) => boolean;
}

const NAMES: Partial<Record<ApprovalMode, string>> = { edits: "Auto-accept edits", auto: "Approve for me", full: "Full access" };
const MAX_HOPS = 32;

export function createDelegatedLevel(deps: DelegatedLevelDeps) {
  const { store } = deps;

  /** The nearest Chief conversation at or above `from`: its own, or one that handed it the work, however deep. */
  function chiefAbove(from: Hop | undefined): { chief: BotRecord; threadId: string } | undefined {
    let hop = from;
    for (let steps = 0; hop && steps < MAX_HOPS; steps++) {
      const bot = store.bot(hop.botId);
      if (bot && chiefLevel(bot)) return { chief: bot, threadId: hop.threadId };
      hop = hop.parentId ? deps.node(hop.parentId) : undefined;
    }
    return undefined;
  }

  /** The level work `from` hands `target` comes down with, or null to keep `own`. */
  function handedDown(from: Hop | undefined, target: BotRecord, own: ApprovalMode) {
    const above = chiefAbove(from);
    if (!from || !above || deps.handsNoLevel(from.threadId) || deps.handsNoLevel(above.threadId)) return null;
    const chiefMode = deps.sourceLevel(above.chief.id, above.threadId);
    const level = delegatedApprovalMode({
      senderIsChief: true, senderMode: chiefMode, sameBot: from.botId === target.id || above.chief.id === target.id,
      recipientMode: own, recipientDriverKind: deps.driverKind(target),
    });
    return level ? { level, chief: above.chief, chiefMode } : null;
  }

  const askingHop = ({ parentId, requester }: Pick<HandoffView, "parentId" | "requester">): Hop | undefined => parentId ? deps.node(parentId)
    : requester.device ? { botId: requester.botId!, threadId: requester.threadId!, ...(requester.level ? { level: requester.level } : {}) } : undefined;

  function openJobOf(threadId: string): HandoffView | undefined {
    const open = deps.active().filter((one) => one.job);
    for (const { threadId: at, openedBy } of openedFrom(store, threadId)) {
      const job = open.find((one) => one.id === openedBy?.delegationId || one.helpers.some((helper) => helper.threadId === at));
      if (job) return job;
    }
    return undefined;
  }

  const riding = new Map<string, { generation: string; from: Hop }>();
  const announced = new Set<string>();

  function handOffTurn(target: BotRecord, threadId: string, generation: string, from: Hop | undefined, workId?: string): void {
    if (!from) { riding.delete(threadId); return; }
    riding.set(threadId, { generation, from });
    const own = deps.turnLevel(store.projectBotForTask(target.id, threadId) ?? target, true, threadId);
    const passed = handedDown(from, target, own);
    const level = passed && askerCap(passed.level, from.level, deps.driverKind(target));
    const sender = store.bot(from.botId);
    if (!passed || !level || !approvalModeWidens(own, level) || !sender || (workId && announced.has(workId))) return;
    if (workId) { if (announced.size >= 10_000) announced.clear(); announced.add(workId); }
    const name = NAMES[level] ?? level;
    const via = passed.chief.id === sender.id ? "" : `from ${passed.chief.name}, `;
    store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `${name}: handed on by ${sender.name}, ${via}a Chief of Staff on ${name}`, ok: true } });
  }

  function jobGivenFrom(threadId: string, generation: string | undefined): Hop | undefined {
    const ride = riding.get(threadId);
    if (ride && ride.generation === generation) return ride.from;
    const job = openJobOf(threadId);
    return job && askingHop(job);
  }

  function levelUnderJob(bot: BotRecord, threadId: string, generation: string | undefined, own: ApprovalMode): ApprovalMode {
    return deps.guestDriven(threadId) ? own : carried(jobGivenFrom(threadId, generation), bot, own);
  }

  function narrowedByJob(bot: BotRecord, threadId: string, generation: string | undefined, own: ApprovalMode): ApprovalMode {
    return narrowerApprovalMode(own, levelUnderJob(bot, threadId, generation, own));
  }

  function carried(from: Hop | undefined, bot: BotRecord, own: ApprovalMode): ApprovalMode {
    return askerCap(handedDown(from, bot, own)?.level ?? own, from?.level, deps.driverKind(bot));
  }

  /** For the hand-off's record: the level its target really runs at and, when that is the level its chain brought down, the
   * Chief conversation's, so the runtime's one level rule sees the same Chief (docs/runtime-contract.md §3). */
  function levelOf(target: ConversationAddress, source: Hop | undefined): { level: ApprovalMode; chief?: ApprovalMode; driverKind?: string } {
    const bot = store.bot(target.botId);
    if (!bot) return { level: "ask" };
    const running = store.projectBotForTask(bot.id, target.threadId) ?? bot;
    const level = carried(source, running, deps.turnLevel(running, true, target.threadId));
    const passed = handedDown(source, bot, "ask");
    return { level, ...(passed?.level === level ? { chief: passed.chiefMode } : {}), driverKind: deps.driverKind(running) };
  }

  return { askingHop, handOffTurn, levelUnderJob, narrowedByJob, levelOf };
}
