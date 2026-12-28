import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Icon } from "@/components/atoms/icons/Icon";
import { IconButton } from "@/components/atoms/IconButton";

export function BackButton({ onBack, label = t("common.back") }: { onBack: () => void; label?: string }) {
  return (
    <IconButton label={label} size="tight" square data-settings-back="" onClick={onBack} className="-ms-[11px] me-px">
      <Icon name="chevron-left" size={14} className="rtl:-scale-x-100 max-sm:in-[.settings-pane-header]:hidden" />
      <Icon name="arrow-left" size={22} className="hidden rtl:-scale-x-100 max-sm:in-[.settings-pane-header]:inline-flex" />
    </IconButton>
  );
}

export function PageIntro({ children }: { children: ReactNode }) {
  return <p className="m-0 px-(--group-words-x,14px) text-pretty text-(length:--row-hint-size,13px)/(--row-hint-line,18px) text-ink-secondary">{children}</p>;
}

export function PaneHeader({ title, onBack, backLabel, headingId, children }: { title: ReactNode; onBack?: () => void; backLabel?: string; headingId?: string; children?: ReactNode }) {
  return (
    <header className="settings-pane-header">
      <div className="flex min-w-0 items-center max-sm:gap-1.5">
        {onBack && <BackButton onBack={onBack} label={backLabel} />}
        <h2 id={headingId} className="settings-pane-title min-w-0 wrap-anywhere outline-none">{title}</h2>
      </div>
      {children}
    </header>
  );
}

export function SidePageHead({ title, about, error, children }: { title: string; about: string; error: string | null | undefined; children?: ReactNode }) {
  return (
    <header className="flex items-center gap-4 px-3.5">
      <div className="min-w-0 flex-1">
        <h2 className="m-0 text-title font-semibold leading-6 text-ink">{title}</h2>
        <p role={error ? "alert" : undefined} className={cn("m-0 text-pretty text-label", error ? "text-danger" : "text-ink-secondary")}>{error ?? about}</p>
      </div>
      {children}
    </header>
  );
}
