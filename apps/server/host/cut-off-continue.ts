import type { RuntimeEvent } from "../contracts.ts";
import { CUT_OFF_NOTE } from "../drivers/openai-chat-final.ts";
import { startOnceFree, type Later } from "./start-once-free.ts";

export const MAX_CUT_CONTINUES = 2;
const CUT_OFF = /^(?:max_tokens|length|max_output_tokens)$/;

export interface CutOffContinueDeps {
  botOf(threadId: string): string | null;
  held(threadId: string): boolean;
  busy(threadId: string): boolean;
  deliversUnseen(threadId: string): boolean;
  carryOn(botId: string, threadId: string, note: string): Promise<unknown>;
  carryOnSettled(threadId: string): void;
  later?: Later;
}

export function createCutOffContinue(deps: CutOffContinueDeps) {
  const replied = new Map<string, { text: string; botId: string | null }>();
  const continued = new Map<string, { count: number; ours: boolean }>();
  const pending = new Map<string, object>();
  const release = (threadId: string, cut: object) => {
    if (pending.get(threadId) === cut) pending.delete(threadId);
    deps.carryOnSettled(threadId);
  };

  return {
    carryOnPending: (threadId: string): boolean => pending.has(threadId),
    onEvent(event: RuntimeEvent): void {
      const { threadId } = event;
      if (event.type === "turn.started") {
        pending.delete(threadId);
        const state = continued.get(threadId);
        if (state?.ours) state.ours = false;
        else if (!deps.deliversUnseen(threadId)) continued.delete(threadId);
        replied.set(threadId, { text: "", botId: deps.botOf(threadId) });
        return;
      }
      const turn = replied.get(threadId);
      if (!turn) return;
      if (event.type === "item.completed" && event.itemType === "assistant_text") turn.text = event.text;
      else if (event.type === "turn.completed" || event.type === "session.exited") {
        replied.delete(threadId);
        if (event.type !== "turn.completed" || !event.ok || !CUT_OFF.test(event.stopReason ?? "") || !turn.text.trim()) return;
        const { botId } = turn;
        const count = continued.get(threadId)?.count ?? 0;
        if (!botId || count >= MAX_CUT_CONTINUES) return;
        const cut = {};
        pending.set(threadId, cut);
        startOnceFree({
          isWanted: () => pending.get(threadId) === cut && !deps.held(threadId),
          isBusy: () => deps.busy(threadId),
          start: () => {
            continued.set(threadId, { count: count + 1, ours: true });
            new Promise((resolve) => resolve(deps.carryOn(botId, threadId, CUT_OFF_NOTE))).catch(() => continued.delete(threadId)).finally(() => release(threadId, cut));
          },
          dropped: () => release(threadId, cut),
        }, deps.later);
      }
    },
  };
}
