import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { BareField } from "@/components/atoms/BareField";
import { Icon } from "@/components/atoms/icons/Icon";
import { IconButton } from "@/components/atoms/IconButton";
import { phoneApp } from "@/lib/store-app";
import { HintOrError, rowCls } from "./Row";
import { Rows } from "./RowGroup";

export function BackButton({ onBack, label = t("common.back") }: { onBack: () => void; label?: string }) {
  return (
    <IconButton label={label} size="tight" square data-settings-back="" onClick={onBack} className="-ms-[11px] me-px">
      <Icon name="chevron-left" size={14} className="rtl:-scale-x-100 max-sm:in-[.settings-pane-header]:hidden" />
      <Icon name="arrow-left" size={22} className="hidden rtl:-scale-x-100 max-sm:in-[.settings-pane-header]:inline-flex" />
    </IconButton>
  );
}

export function PageIntro({ children }: { children: ReactNode }) {
  return <p className="m-0 sm:in-[[data-settings-scroll]]:-mt-[18px] px-(--group-words-x,14px) text-pretty text-(length:--row-hint-size,13px)/(--row-hint-line,18px) text-ink-secondary">{children}</p>;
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

interface Rename { label: string; value: string; maxLength: number; onChange: (name: string) => void }

export function SidePageHead({ title, rename, about, error, wide = false, children }: { title: string; rename?: Rename; about?: string; error?: string | null; wide?: boolean; children?: ReactNode }) {
  const words = error ? <HintOrError hint={about} error={error} /> : about;
  if (phoneApp() && !rename) {
    return children
      ? <Rows look="page" className="mt-1"><div className={cn(rowCls, "text-(length:--row-title-size,16px)/(--row-title-line,22px)")}><div className="min-w-0 flex-1 text-pretty">{words}</div>{children}</div></Rows>
      : <PageIntro>{words}</PageIntro>;
  }
  return (
    <header className={cn("flex items-center gap-x-4 gap-y-2 px-3.5", wide && "@max-[420px]:flex-wrap")}>
      <div className={cn("min-w-0 flex-1", wide && "@max-[420px]:basis-full")}>
        <h2 dir="auto" className="m-0 text-title font-semibold leading-6 text-ink">
          {rename ? (
            <BareField aria-label={rename.label} value={rename.value} placeholder={title} maxLength={rename.maxLength} onValueChange={rename.onChange}
              className="-mx-1.5 block w-[calc(100%+12px)] truncate rounded-square px-1.5 hover:bg-quiet focus:bg-fill" />
          ) : title}
        </h2>
        {wide
          ? (error || about) && <p role={error ? "alert" : undefined} title={error || undefined} className={cn("m-0 truncate text-label", error ? "text-danger" : "text-ink-secondary")}>{error || about}</p>
          : words && <p className="m-0 text-pretty text-label text-ink-secondary">{words}</p>}
      </div>
      {children}
    </header>
  );
}
