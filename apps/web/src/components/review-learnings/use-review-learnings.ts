import { useEffect, useState, useSyncExternalStore } from "react";

import { t } from "@/lib/i18n";
import { useRereadOn } from "@/lib/list-changes";
import { fetchLibrary, forgetFact, keepFact, type LibraryView } from "@/lib/memory-library";
import { friendlyError } from "@/lib/plain-error";

export type Learnings = Pick<LibraryView, "review" | "approved">;

const read = new Map<string, Learnings>();
const watchers = new Set<() => void>();

const subscribe = (watch: () => void) => {
  watchers.add(watch);
  return () => { watchers.delete(watch); };
};

async function readLearnings(botId: string): Promise<void> {
  try {
    const answer: Partial<Learnings> = await fetchLibrary(botId);
    read.set(botId, { review: answer.review ?? [], approved: answer.approved ?? [] });
    for (const watch of Array.from(watchers)) watch();
  } catch {
    return;
  }
}

export function useReviewLearnings(botId: string): Learnings | null {
  const snapshot = () => read.get(botId) ?? null;
  const learnings = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => { void readLearnings(botId); }, [botId]);
  useRereadOn(["memory"], () => void readLearnings(botId));
  return learnings;
}

export function useReviewAnswer(botId: string): { busy: boolean; error: string | null; approve: (id: string) => void; reject: (id: string) => void } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = (send: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    send().catch((cause: unknown) => setError(friendlyError(cause, t("botPanel.memory.changeFailed")))).then(() => readLearnings(botId)).finally(() => setBusy(false));
  };
  return { busy, error, approve: (id) => answer(() => keepFact(botId, id)), reject: (id) => answer(() => forgetFact(botId, id)) };
}
