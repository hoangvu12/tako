import { useState } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { api, ApiError } from "@/state/store";

export function useUndo(threadId: string | undefined, requestId: string | undefined) {
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string>();
  const undo = () => {
    if (!threadId || !requestId || undoing) return;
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

const PLACE = "col-start-1 row-start-1 inline-flex min-h-6 items-center justify-center rounded-full px-2 whitespace-nowrap";

export function UndoSlot({ undone, undoing, onUndo, at = "start", takesBack = "change", className }: { undone: boolean; undoing: boolean; onUndo?: () => void; at?: "start" | "end"; takesBack?: keyof typeof WORDS; className?: string }) {
  if (!undone && !onUndo) return null;
  const words = WORDS[takesBack];
  const side = at === "end" ? "justify-self-end" : "justify-self-start";
  return (
    <span data-undo-slot="" className={cn("inline-grid shrink-0 text-ink-secondary", className)}>
      <span aria-hidden="true" className={cn(PLACE, "invisible")}>{t(words.undo)}</span>
      <span aria-hidden="true" className={cn(PLACE, "invisible")}>{t(words.undone)}</span>
      {undone
        ? <span className={cn(PLACE, side, "text-ink-tertiary")}>{t(words.undone)}</span>
        : <button type="button" onClick={onUndo} disabled={undoing}
            className={cn(PLACE, side, "cursor-pointer transition-[background-color,color] duration-[120ms] ease-out hover:bg-menu-hover hover:text-ink active:bg-menu-active focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-focus disabled:opacity-60 motion-reduce:transition-none")}>
            {t(undoing ? "automations.card.undoing" : words.undo)}
          </button>}
    </span>
  );
}
