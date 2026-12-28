import { use, type ReactNode } from "react";

import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { Pressable } from "@/components/atoms/Pressable";
import { InDrawer } from "@/components/molecules/Window";
import { Check, ChevronRight, Loader2, Star } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { modelBlurb } from "@/lib/model-friendly";
import type { MenuModelRow } from "@/lib/simple-model-menu";
import type { InstanceInfo } from "@/state/store";
import { MENU_GUTTER, MENU_LINE, MENU_STROKE, PICKED_ROW, SIMPLE_MENU_META, SIMPLE_MENU_ROW } from "./picker-look";

export const Gutter = ({ children }: { children?: ReactNode }) => <span className={MENU_GUTTER}>{children}</span>;
export const Forward = () => <ChevronRight size={16} strokeWidth={MENU_STROKE} className="shrink-0 text-ink-tertiary rtl:-scale-x-100" aria-hidden="true" />;
export const PickedTick = () => <Check size={use(InDrawer) ? 20 : 14} className="shrink-0 text-accent-text" aria-hidden="true" />;

export function StillLooking({ children }: { children: string }) {
  return (
    <div role="status" className={cn(MENU_LINE, "text-ink-tertiary")}>
      <Gutter><Loader2 size={14} className="animate-spin" aria-hidden="true" /></Gutter>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </div>
  );
}

export function RowLines({ label, children }: { label: ReactNode; children?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate drawer:line-clamp-2 drawer:whitespace-normal drawer:wrap-anywhere">{label}</span>
      {children}
    </span>
  );
}

export function ModelRow({ instance, row, logo, account, waiting, onPick, onToggleStar }: {
  instance: InstanceInfo;
  row: MenuModelRow;
  logo?: string;
  account?: string;
  waiting: boolean;
  onPick: (instance: InstanceInfo, model: string, variant?: string) => void;
  onToggleStar?: (key: string) => void;
}) {
  const { option } = row;
  const iconSize = use(InDrawer) ? 20 : 14;
  const reason = row.blocked ? t("model.orgBlocked") : undefined;
  const starrable = !row.blocked && !row.auto && onToggleStar;
  return (
    <div data-model-row className="group/star relative">
      <Pressable
        data-menu-row
        data-org-blocked={row.blocked || undefined}
        disabled={row.blocked}
        aria-pressed={row.current}
        aria-busy={waiting || undefined}
        aria-label={[option.label, option.provider, account ?? logo, reason].filter(Boolean).join(" · ")}
        title={[option.label, option.provider, account ?? logo, reason ?? modelBlurb(option)].filter(Boolean).join(" · ")}
        tabIndex={-1}
        onClick={() => onPick(instance, row.model ?? option.id, row.variant)} className={cn(SIMPLE_MENU_ROW, PICKED_ROW, "min-h-8", starrable ? "pe-8 drawer:pe-14" : "pe-2")}>
        <Gutter>{logo && <InstanceProviderMark instance={instance} size={iconSize} subtle />}</Gutter>
        <RowLines label={row.label}>
          {row.route && <span data-picker-route className={SIMPLE_MENU_META}>{row.route}</span>}
          {account && <span data-picker-row-account className={SIMPLE_MENU_META}>{account}</span>}
          {reason && <span data-picker-org-blocked className={SIMPLE_MENU_META}>{reason}</span>}
        </RowLines>
        {waiting ? <Loader2 size={iconSize} className="shrink-0 animate-spin text-ink-tertiary" aria-hidden="true" />
          : row.current && <PickedTick />}
      </Pressable>
      {starrable && (
        <Pressable
          data-star-toggle
          tabIndex={-1}
          aria-pressed={row.starred}
          aria-label={t(row.starred ? "model.picker.unstar" : "model.picker.star", { name: row.label })}
          onClick={() => onToggleStar(row.star)} className={cn("absolute end-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-square text-ink-tertiary transition-colors hover:bg-ink/[0.08] hover:text-ink focus-visible:opacity-100 drawer:end-2 drawer:size-11 drawer:rounded-full", row.starred ? "text-accent-text hover:text-accent-text" : !row.current && "opacity-0 group-hover/star:opacity-100 group-focus-within/star:opacity-100 touch:opacity-100")}>
          <Star size={iconSize} fill={row.starred ? "currentColor" : "none"} aria-hidden="true" />
        </Pressable>
      )}
    </div>
  );
}
