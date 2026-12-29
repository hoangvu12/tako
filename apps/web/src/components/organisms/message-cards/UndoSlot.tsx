import { useState } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { api, ApiError } from "@/state/store";
import { TextButton } from "@/components/atoms/TextButton";

export function useUndo(threadId: string | undefined, requestId: string | undefined) {
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string>();
  const undo = () => {
    if (!threadId || !requestId) return;
    setUndoing(true);
    setError(undefined);
    api(`/api/threads/${threadId}/undo`, { method: "POST", body: JSON.stringify({ requestId }) })
      .catch((failure: unknown) => setError(failure instanceof ApiError && failure.body?.code === "changed-since" ? t("automations.card.changedSince") : friendlyError(failure)))
      .finally(() => setUndoing(false));
  };
  return { undo, undoing, error };
}

const WORDS = {
  change: { undo: "automations.card.undo", undone: "approval.applied.undone" },
  rule: { undo: "permCard.undoRule", undone: "permCard.ruleRemoved" },
} as const;

const PLACE = "col-start-1 row-start-1 inline-flex min-h-6 items-center justify-center px-1.5 whitespace-nowrap";

export function UndoSlot({ undone, undoing, onUndo, roomKept = false, at = "start", takesBack = "change", className }: { undone: boolean; undoing: boolean; onUndo?: () => void; roomKept?: boolean; at?: "start" | "end"; takesBack?: keyof typeof WORDS; className?: string }) {
  if (!undone && !onUndo && !roomKept) return null;
  const words = WORDS[takesBack];
  const side = at === "end" ? "justify-self-end" : "justify-self-start";
  return (
    <span data-undo-slot="" className={cn("inline-grid shrink-0 text-ink-secondary", className)}>
      <span aria-hidden="true" className={cn(PLACE, "invisible")}>{t(words.undo)}</span>
      <span aria-hidden="true" className={cn(PLACE, "invisible")}>{t(words.undone)}</span>
      {undone
        ? <span className={cn(PLACE, side, "text-ink-tertiary")}>{t(words.undone)}</span>
        : onUndo && <TextButton size="inline" busy={undoing} onClick={onUndo} className={cn("col-start-1 row-start-1 self-center", side)}>{t(words.undo)}</TextButton>}
    </span>
  );
}
