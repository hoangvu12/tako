import { useState, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { Pressable } from "@/components/atoms/Pressable";
import { TextButton } from "@/components/atoms/TextButton";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { EmptyNote } from "@/components/molecules/EmptyNote";
import { groupNoteCls } from "@/components/molecules/RowGroup";
import { SearchField } from "@/components/molecules/SearchField";
import type { SideCheck } from "./use-apps";
import { CATEGORIES, CATEGORY_LABEL, type Category } from "./catalog";
import type { AppListPage } from "./open";

export const formatCount = (count: number) => new Intl.NumberFormat(activeLocale()).format(count);

const samePage = (a: AppListPage, b: AppListPage | null) => b !== null && a.kind === b.kind && (a.kind !== "category" || a.category === (b as { category?: Category }).category);

export function AppsRail({ at, connectedCount, total, categories, onPick, onTemplates }: {
  at: AppListPage | null;
  connectedCount: number | null;
  total: number | null;
  categories: ReadonlyArray<{ category: Category; count: number }> | null;
  onPick: (page: AppListPage) => void;
  onTemplates: () => void;
}) {
  const item = (page: AppListPage, label: string, count?: number, icon?: IconName) => (
    <Pressable key={label} className="settings-nav-item" aria-current={samePage(page, at) ? "page" : undefined} onClick={() => onPick(page)}>
      {icon && <Icon name={icon} size={16} className="text-ink-secondary" />}
      <span>{label}</span>
      {count !== undefined && <span className="ms-auto text-small text-ink-tertiary tabular-nums">{formatCount(count)}</span>}
    </Pressable>
  );
  return (
    <nav className="settings-nav" aria-label={t("connectApps.section.apps")}>
      <div className="settings-nav-list">
        {item({ kind: "home" }, t("connectApps.yourApps"), connectedCount ?? undefined, "plug")}
        {item({ kind: "popular" }, t("connectApps.popular"), undefined, "star")}
        {item({ kind: "all" }, t("connectApps.allApps"), total ?? undefined, "layout-grid")}
      </div>
      <div role="group" aria-labelledby="apps-rail-categories" className="settings-nav-group">
        <p id="apps-rail-categories" className="settings-nav-label">{t("connectApps.categories")}</p>
        <div className="settings-nav-list">
          {(categories ?? CATEGORIES.map((category) => ({ category, count: undefined }))).map(({ category, count }) => item({ kind: "category", category }, t(CATEGORY_LABEL[category]), count))}
        </div>
      </div>
      <Pressable className="settings-nav-item mt-auto justify-between" data-bot-templates-link="" onClick={onTemplates}>
        <span className="text-ink-secondary">{t("connectApps.templates")}</span>
        <Icon name="arrow-right-up" size={14} className="text-ink-secondary" />
      </Pressable>
    </nav>
  );
}

export function AppSearch({ query, total, onQuery, onKeyDown }: {
  query: string;
  total: number | null;
  onQuery: (query: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const label = total === null ? t("connectApps.searchAll") : t("connectApps.searchApps", { count: formatCount(total) });
  return <div data-apps-search="" className="shrink-0 px-6 pt-[18px] max-sm:px-4 max-sm:pt-0"><SearchField enterKeyHint="search" autoCapitalize="none" label={label} value={query} onChange={onQuery} onKeyDown={onKeyDown} /></div>;
}

export const listedNames = (names: string[]) => new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(names);
const uncheckedWords = (checks: readonly SideCheck[]) => t("connectApps.unchecked.some", { what: listedNames(checks.map(({ name }) => name)) });

function CheckAgain({ checks, className }: { checks: readonly SideCheck[]; className?: string }) {
  const [busy, setBusy] = useState(false);
  const askAgain = async () => {
    setBusy(true);
    await Promise.all(checks.map((check) => check.askAgain()));
    setBusy(false);
  };
  return (
    <TextButton size="small" busy={busy} onClick={() => void askAgain()} className={className}>{t("connectApps.retry")}</TextButton>
  );
}

const ABOVE_THE_ROWS = "-mt-6 wrap-anywhere";

export function TopNote({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  return <EmptyNote title={title} action={action} className={ABOVE_THE_ROWS}>{children}</EmptyNote>;
}

export function UncheckedList({ checks }: { checks: readonly SideCheck[] }) {
  return <TopNote title={uncheckedWords(checks)} action={<CheckAgain checks={checks} />} />;
}

export function BesideConnected({ unchecked, foundLate }: { unchecked: readonly SideCheck[]; foundLate: string[] }) {
  if (!unchecked.length && !foundLate.length) return null;
  const words = unchecked.length ? uncheckedWords(unchecked) : t("connectApps.alsoConnected", { what: listedNames(foundLate) });
  return (
    <div className="flex max-w-[70%] min-w-0 items-center gap-2 text-small text-ink-secondary">
      <span title={words} className="truncate">{words}</span>
      {unchecked.length > 0 && <CheckAgain checks={unchecked} className="-my-1 -me-1.5" />}
    </div>
  );
}

export function UnderTheCard({ children, ...rest }: { children: ReactNode; role?: "status" }) {
  return <p {...rest} className={cn(groupNoteCls, "mt-[calc(var(--group-note-gap,8px)-24px)]")}>{children}</p>;
}
