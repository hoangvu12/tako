import type { ReactNode } from "react";
import { CircleAlert } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { TextButton } from "@/components/atoms/TextButton";
import { KeyCheckNote } from "./KeyCheckNote";
import type { KeyEditing } from "./use-key-editing";

export function KeyProblem({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <p role="alert" className={cn("m-0 flex gap-1.5 text-small text-danger", className)}>
      <CircleAlert size={13} aria-hidden="true" className="mt-px shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function KeyMessages({ editing, className, children }: { editing: KeyEditing; className?: string; children?: ReactNode }) {
  const { target, notice, failure, check, verdict, busy, saveAnyway } = editing;
  return (
    <div className={cn("flex flex-col gap-1.5 text-small empty:hidden", className)}>
      {notice && <p role="alert" className="m-0 text-danger">{notice}</p>}
      {failure && <KeyProblem>{t("keys.row.failed", { reason: failure })}</KeyProblem>}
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
