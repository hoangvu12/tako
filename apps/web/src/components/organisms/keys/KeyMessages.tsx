import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { TextButton } from "@/components/atoms/TextButton";
import { Problem } from "@/components/molecules/Problem";
import { KeyCheckNote } from "./KeyCheckNote";
import type { KeyEditing } from "./use-key-editing";

export function KeyMessages({ editing, className, children }: { editing: KeyEditing; className?: string; children?: ReactNode }) {
  const { target, notice, failure, check, verdict, busy, saveAnyway } = editing;
  return (
    <div className={cn("flex flex-col gap-1.5 text-small empty:hidden", className)}>
      <Problem at="inline">{notice}</Problem>
      <Problem at="inline">{failure && t("keys.row.failed", { reason: failure })}</Problem>
      {check && <KeyCheckNote view={check} creditHref={target.creditHref} busy={busy !== null} onSaveAnyway={saveAnyway} />}
      {children}
      {verdict && <p role="status" className="m-0 whitespace-pre-line text-ink-secondary">{verdict}</p>}
    </div>
  );
}

export function CheckAgain({ editing: { isChecking, busy, recheck }, className }: { editing: KeyEditing; className: string }) {
  return (
    <TextButton size="small" busy={isChecking} data-key-check disabled={busy !== null} onClick={() => void recheck()} className={className}>
      {t("common.checkAgain")}
    </TextButton>
  );
}
