import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { X } from "../../icons";
import { BackGlyph, RoundButton } from "../RoundButton";
import type { SheetProps } from "./sheet-props";

export function SheetHeader({ title, back, onClose, trailing, className }: Pick<SheetProps, "title" | "back" | "onClose" | "trailing"> & { className: string }) {
  return (
    <div className={cn("flex min-h-[52px] shrink-0 items-center gap-3 px-4 pb-2", className)}>
      {back && <RoundButton label={t("mobile.sheet.back")} onClick={back}><BackGlyph /></RoundButton>}
      <div className={cn("min-w-0 flex-1 text-title font-semibold text-ink", typeof title === "string" ? "line-clamp-2 wrap-anywhere" : "truncate", !back && "ps-1")}>{title}</div>
      {trailing}
      {!back && <RoundButton label={t("mobile.sheet.close")} onClick={onClose}><X size={18} /></RoundButton>}
    </div>
  );
}

export function SheetBody({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("mobile-sheet-body relative min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain pb-[max(var(--m-safe-bottom),16px)] flex-1", className)}>
      {children}
    </div>
  );
}

export function PushBody({ flush, className, children }: { flush: boolean; className?: string; children: ReactNode }) {
  if (!flush) return <SheetBody className={className}>{children}</SheetBody>;
  return <div className={cn("relative flex min-h-0 flex-1 flex-col overflow-hidden pb-[var(--m-safe-bottom)]", className)}>{children}</div>;
}
