import type { RuntimeEvent } from "../contracts.ts";
import { CUT_OFF_NOTE } from "../drivers/openai-chat-final.ts";

export const MAX_CUT_CONTINUES = 2;
const START_DELAY_MS = 400;
const CUT_OFF = /^(?:max_tokens|length|max_output_tokens)$/;

export interface CutOffContinueDeps {
  botOf(threadId: string): string | null;
  cannotStartNow(threadId: string): boolean;
  carryOn(botId: string, threadId: string, note: string): Promise<unknown>;
  carryOnSettled(threadId: string): void;
  later?: (run: () => void, ms: number) => void;
}

export function createCutOffContinue(deps: CutOffContinueDeps) {
  const later = deps.later ?? ((run: () => void, ms: number) => { setTimeout(run, ms).unref?.(); });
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
        else continued.delete(threadId);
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
        later(() => {
          if (pending.get(threadId) !== cut) return;
          if (deps.cannotStartNow(threadId)) return release(threadId, cut);
          continued.set(threadId, { count: count + 1, ours: true });
          new Promise((resolve) => resolve(deps.carryOn(botId, threadId, CUT_OFF_NOTE))).catch(() => continued.delete(threadId)).finally(() => release(threadId, cut));
        }, START_DELAY_MS);
      }
    },
  };
}
