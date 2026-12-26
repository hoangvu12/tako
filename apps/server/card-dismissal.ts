import { isPersistentQuestionCard, QUESTION_DISMISS_MESSAGE } from "../../packages/shared/ask-question.ts";
import type { Message, Store } from "./store.ts";

export function dismissQuestionCard(
  store: Pick<Store, "patchMessage">,
  threadId: string,
  pending: Message | undefined,
  body: { dismiss?: unknown; message?: unknown },
): { status: number; body: Record<string, unknown> } | null {
  if (!pending?.card || !isPersistentQuestionCard(pending.card) || !(body.dismiss === true || body.message === QUESTION_DISMISS_MESSAGE)) return null;
  if (pending.card.answered !== "answer" || pending.card.dismissed) {
    return { status: 409, body: { error: "answer this question before dismissing it" } };
  }
  store.patchMessage(threadId, pending.id, { card: { ...pending.card, dismissed: true } });
  return { status: 200, body: { ok: true, dismissed: true } };
}
