import { useCallback, useSyncExternalStore } from "react";
import { onDraftText } from "@/lib/drafts";
import type { ComposerField } from "./use-composer-field";

export interface Trigger { key: string; start: number; query: string; end: number }

export function useTrigger({ draftId, caret, read }: ComposerField, find: (text: string, caret: number) => { start: number; query: string } | null): Trigger | null {
  const keyNow = () => {
    const found = find(read(), caret.at());
    return found && `${found.start}:${found.query}`;
  };
  const subscribe = useCallback((listener: () => void) => {
    const leaveDraft = onDraftText(draftId, listener), leaveCaret = caret.subscribe(listener);
    return () => { leaveDraft(); leaveCaret(); };
  }, [draftId, caret]);
  const key = useSyncExternalStore(subscribe, keyNow, keyNow);
  if (key === null) return null;
  const colon = key.indexOf(":"), start = Number(key.slice(0, colon)), query = key.slice(colon + 1);
  return { key, start, query, end: start + 1 + query.length };
}
