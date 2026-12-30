import type { RuntimeEvent } from "../contracts.ts";
import { startOnceFree, type Later } from "./start-once-free.ts";
import { closed, counts, openItems, progressLine, type Checklist } from "../batch-checklist.ts";

export const MAX_BATCH_CONTINUES = 200;
export const MAX_PAUSES_IN_A_ROW = 6;
const NOTE_ITEMS_MAX = 40;
const NO_CARRY_ON = new Set(["cancelled", "interrupted", "auth_required", "setup_required"]);

export type BatchLine = { kind: "continuing"; progress: string } | { kind: "paused"; progress: string; done: number; total: number; until: number; minutes: number };

export interface BatchContinueDeps {
  /** The bot of a one-on-one chat this may carry on, or null. */
  botOf(threadId: string): string | null;
  read(botId: string, threadId: string): Checklist | null;
  /** Something waits on the person, or a message of theirs is queued. */
  held(threadId: string): boolean;
  busy(threadId: string): boolean;
  /** The turn that just ended was refused by its AI's usage limit: the wait for the reset carries the list on. */
  limited?(threadId: string, turnId?: string): boolean;
  carryOn(botId: string, threadId: string, note: string): Promise<unknown>;
  /** The quiet line the person sees: "12 of 94 sent, continuing with the rest". */
  line(threadId: string, line: BatchLine): void;
  later?: Later;
  now?: () => number;
}

export function batchNote(list: Checklist): string {
  const open = openItems(list);
  const shown = open.slice(0, NOTE_ITEMS_MAX);
  const more = open.length > shown.length ? `; and ${open.length - shown.length} more (checklist status lists them)` : "";
  return `[Tako app: your checklist "${list.title}" is not finished: ${progressLine(list)}, ${open.length} still open. This carries on the person's own request for this list and adds no approval for anything else. Work through the open items now, in order, ticking each with the checklist tool right after it is finished. Every ticked item is done: never repeat it. Open: ${shown.join("; ")}${more}. If a site rate-limits you, call checklist pause. If only the person can unblock you (signed out, the site blocks you), say exactly what you need in one line and stop.]`;
}

interface Thread { botId: string; closedAtStart: number; ours: boolean; continues: number; pauses: number; pausedUntil: number }

export function createBatchContinue(deps: BatchContinueDeps) {
  const now = deps.now ?? Date.now;
  const threads = new Map<string, Thread>();
  const pauses = new Map<string, number>();

  const openList = (botId: string, threadId: string): Checklist | null => {
    const list = deps.read(botId, threadId);
    return list && counts(list).open > 0 ? list : null;
  };

  return {
    active(threadId: string): boolean {
      const botId = deps.botOf(threadId);
      return botId !== null && openList(botId, threadId) !== null;
    },

    pause(threadId: string, untilMs: number): void {
      pauses.set(threadId, untilMs);
    },

    onEvent(event: RuntimeEvent): void {
      const { threadId } = event;
      if (event.type === "turn.started") {
        const botId = deps.botOf(threadId);
        const previous = threads.get(threadId);
        if (!botId) { threads.delete(threadId); return; }
        const list = deps.read(botId, threadId);
        const chain = previous?.ours ? previous : { continues: 0, pauses: 0 };
        threads.set(threadId, { botId, closedAtStart: closed(list), ours: false, continues: chain.continues, pauses: chain.pauses, pausedUntil: 0 });
        pauses.delete(threadId);
        return;
      }
      if (event.type !== "turn.completed" && event.type !== "session.exited") return;
      const state = threads.get(threadId);
      if (!state) return;
      const pausedUntil = pauses.get(threadId) ?? 0;
      pauses.delete(threadId);
      if (event.type === "session.exited" || NO_CARRY_ON.has(event.stopReason ?? "") || (!event.ok && deps.limited?.(threadId, event.turnId))) { threads.delete(threadId); return; }
      const list = openList(state.botId, threadId);
      if (!list) { threads.delete(threadId); return; }
      const progressed = closed(list) > state.closedAtStart;
      const paused = pausedUntil > now();
      if (!progressed && !paused) { threads.delete(threadId); return; }
      if (state.continues >= MAX_BATCH_CONTINUES || (paused && state.pauses >= MAX_PAUSES_IN_A_ROW)) { threads.delete(threadId); return; }
      const pauseMs = paused ? pausedUntil - now() : undefined;
      if (pauseMs !== undefined) deps.line(threadId, { kind: "paused", progress: progressLine(list), done: counts(list).done, total: counts(list).total, until: pausedUntil, minutes: Math.max(1, Math.round(pauseMs / 60_000)) });
      const carryOn = () => {
        const current = openList(state.botId, threadId);
        if (!current) { threads.delete(threadId); return; }
        state.ours = true;
        state.continues += 1;
        state.pauses = paused ? state.pauses + 1 : 0;
        deps.line(threadId, { kind: "continuing", progress: progressLine(current) });
        deps.carryOn(state.botId, threadId, batchNote(current)).catch(() => threads.delete(threadId));
      };
      startOnceFree({
        isWanted: () => threads.get(threadId) === state && !deps.held(threadId),
        isBusy: () => deps.busy(threadId),
        start: carryOn,
      }, deps.later, pauseMs);
    },
  };
}

export type BatchContinue = ReturnType<typeof createBatchContinue>;
