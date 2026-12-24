// Cards of features that are gone (lending a computer to a Cloud: its "turn on your computer" asks and its lifts) may
// still sit open in old conversations. Nothing answers them any more, so they are closed at startup.
import { optionCardsForTools, threadsWithSuggestion } from "./message-db.ts";
import type { Store } from "./store.ts";

const RETIRED_SUGGESTION = { kind: "helperKey", text: "Want me to sort your email? Add a Jev key or an OpenRouter key for decisions." };
const RETIRED_TOOLS = ["turn_on_your_computer", "lending_lift"];

export function dismissRetiredCards(store: Store): number {
  let dismissed = 0;
  for (const { threadId, messageId } of optionCardsForTools(RETIRED_TOOLS)) {
    const card = store.messagesFor(threadId).find((message) => message.id === messageId)?.card;
    if (!card || card.answered || card.dismissed || card.expired || card.stopped) continue;
    if (store.patchMessage(threadId, messageId, { card: { ...card, answered: "deny", dismissed: true } })) dismissed += 1;
  }
  return dismissed;
}

/** The removed add-a-key suggestion leaves the conversation; what followed it hangs on what came before it. */
export function removeRetiredSuggestions(store: Store): void {
  for (const threadId of threadsWithSuggestion(RETIRED_SUGGESTION.kind, RETIRED_SUGGESTION.text)) {
    const rows = store.messagesFor(threadId);
    const gone = new Map(rows.filter((row) => (row.setupSuggestion?.kind as string | undefined) === RETIRED_SUGGESTION.kind).map((row) => [row.id, row.parentId ?? null]));
    const above = (id: string | null): string | null => {
      let at = id;
      while (at !== null && gone.has(at)) at = gone.get(at)!;
      return at;
    };
    const kept = rows.filter((row) => !gone.has(row.id)).map((row) => (row.parentId && gone.has(row.parentId) ? { ...row, parentId: above(row.parentId) } : row));
    store.replaceTranscript(threadId, kept, above(store.activeLeaf(threadId)));
  }
}
