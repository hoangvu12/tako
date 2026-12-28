import type { ReactNode } from "react";
import { Check, CircleAlert } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Spinner } from "@/components/atoms/Spinner";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { rowCls, rowHintLineCls, rowTitleCls } from "@/components/molecules/Row";
import type { KeyEntry, SavedState } from "./key-catalog";

export const KEY_TEXT = "min-w-0 flex-1 truncate px-2.5 font-mono text-small leading-8";
const MASK = "••••••••";

export function KeyMarkIcon({ entry }: { entry: KeyEntry }) {
  const { mark } = entry;
  if ("icon" in mark) {
    const Icon = mark.icon;
    return <Icon size={16} aria-hidden="true" className="shrink-0 text-ink-tertiary transition-colors group-hover:text-ink-secondary group-focus-within:text-ink-secondary" />;
  }
  return <InstanceProviderMark instance={{ driverKind: mark.driverKind, ...(mark.preset ? { icon: { kind: "preset", preset: mark.preset } } : {}) }} size={16} subtle />;
}

export type KeyStatus = { tone: "busy" | "ok" | "bad"; text: string } | null;

export function KeyStatusChip({ status, className }: { status: KeyStatus; className?: string }) {
  return (
    <span aria-live="polite" className={cn("flex min-h-5 shrink-0 items-center gap-1 text-small leading-5 text-ink-secondary", className)}>
      {status?.tone === "busy" && <Spinner size="note" />}
      {status?.tone === "ok" && <Check size={13} aria-hidden="true" className="text-success" />}
      {status?.tone === "bad" && <CircleAlert size={13} aria-hidden="true" className="text-danger" />}
      {status && <span className={cn(status.tone === "bad" && "text-danger")}>{status.text}</span>}
    </span>
  );
}

export const maskOf = (saved: SavedState) => `${MASK}${saved.last4 ?? ""}`;

export function MaskedWords({ saved, label }: { saved: SavedState; label: string }) {
  return (
    <>
      <span aria-hidden="true">{maskOf(saved)}</span>
      <span className="sr-only">{saved.last4 ? t("keys.row.endsIn", { label, last4: saved.last4 }) : t("keys.row.savedKey", { label })}</span>
    </>
  );
}

export function MaskedKey({ saved, label }: { saved: SavedState; label: string }) {
  return (
    <span data-key-masked className={cn(KEY_TEXT, "min-w-[min(100%,10rem)] select-none text-ink-secondary")}>
      <MaskedWords saved={saved} label={label} />
    </span>
  );
}

export function KeyActionLabel({ children }: { children: ReactNode }) {
  return <SteadyLabel words={[t("keys.row.add"), t("keys.row.setUp"), t("keys.row.change"), t("keys.row.open")]}>{children}</SteadyLabel>;
}

export function KeyPlainRow({ mark, title, hint, actions, titleId, children, ...rest }: {
  mark: ReactNode;
  title: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  titleId: string;
  children?: ReactNode;
  [data: `data-${string}`]: string | undefined;
}) {
  return (
    <div role="group" aria-labelledby={titleId} {...rest} className={cn(rowCls, "group flex-col items-stretch justify-center gap-0 scroll-mt-24 data-[key-highlight]:bg-ink/[0.06]!")}>
      <div className="flex items-center gap-x-[var(--row-gap,8px)] gap-y-2 max-sm:flex-wrap">
        <span className="flex size-6 shrink-0 items-center justify-center">{mark}</span>
        <div className="min-w-0 flex-1 max-sm:basis-36">
          <div id={titleId} data-row-title="" className={cn(rowTitleCls, "truncate")}>{title}</div>
          {hint && <div data-row-hint="" className={rowHintLineCls}>{hint}</div>}
        </div>
        {actions && <span className="ms-auto flex shrink-0 items-center gap-2">{actions}</span>}
      </div>
      {children}
    </div>
  );
}
