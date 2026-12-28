import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { activeLocale, t } from "@/lib/i18n";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { RowWords } from "./AppRow";
import type { SideCheck } from "./use-apps";
import { CATEGORIES, CATEGORY_LABEL, type Category } from "./catalog";
import type { AppListPage } from "./open";

export const formatCount = (count: number) => new Intl.NumberFormat(activeLocale()).format(count);

export function Group({ title, beside, tight = false, children, ...rest }: { title?: string; beside?: ReactNode; tight?: boolean; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  const id = useId();
  return (
    <section className="ca-group" data-tight={tight ? "" : undefined} aria-labelledby={title ? id : undefined} {...rest}>
      {title && <h3 id={id} className="ca-group-title">{title}</h3>}
      {beside}
      <div className="ca-card">{children}</div>
    </section>
  );
}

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
    <button key={label} type="button" className="settings-nav-item" aria-current={samePage(page, at) ? "page" : undefined} onClick={() => onPick(page)}>
      {icon && <Icon name={icon} size={16} className="text-ink-secondary" />}
      <span>{label}</span>
      {count !== undefined && <span className="ca-rail-count">{formatCount(count)}</span>}
    </button>
  );
  return (
    <nav className="settings-nav ca-rail" aria-label={t("connectApps.section.apps")}>
      {item({ kind: "home" }, t("connectApps.yourApps"), connectedCount ?? undefined, "plug")}
      {item({ kind: "popular" }, t("connectApps.popular"), undefined, "star")}
      {item({ kind: "all" }, t("connectApps.allApps"), total ?? undefined, "layout-grid")}
      <div role="group" aria-labelledby="ca-rail-categories" className="settings-nav-group">
        <p id="ca-rail-categories" className="settings-nav-label">{t("connectApps.categories")}</p>
        {(categories ?? CATEGORIES.map((category) => ({ category, count: undefined }))).map(({ category, count }) => item({ kind: "category", category }, t(CATEGORY_LABEL[category]), count))}
      </div>
      <button type="button" className="settings-nav-item ca-rail-last" data-bot-templates-link="" onClick={onTemplates}>
        <span>{t("connectApps.templates")}</span>
        <Icon name="arrow-right-up" size={14} className="text-ink-secondary" />
      </button>
    </nav>
  );
}

export function SearchField({ query, total, onQuery, onKeyDown }: {
  query: string;
  total: number | null;
  onQuery: (query: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const label = total === null ? t("connectApps.searchAll") : t("connectApps.searchApps", { count: formatCount(total) });
  return (
    <div className="ca-field">
      <Icon name="search" size={16} />
      <input ref={input} type="text" role="searchbox" enterKeyHint="search" autoComplete="off" autoCapitalize="none" spellCheck={false}
        aria-label={label} placeholder={label} value={query} onChange={(event) => onQuery(event.target.value)} onKeyDown={onKeyDown} />
      {query && (
        <button type="button" className="ca-clear" aria-label={t("connectApps.clearSearch")} onClick={() => { onQuery(""); input.current?.focus(); }}>
          <Icon name="close" size={16} />
        </button>
      )}
    </div>
  );
}

export function EmptyList({ icon, title, hint, oneLineEach = false }: { icon?: IconName; title: string; hint: ReactNode; oneLineEach?: boolean }) {
  return (
    <div className="ca-empty" data-one-line-each={oneLineEach ? "" : undefined}>
      {icon && <span className="ca-empty-mark" aria-hidden="true"><Icon name={icon} size={16} /></span>}
      <strong>{title}</strong>
      <span>{hint}</span>
    </div>
  );
}

export const listedNames = (names: string[]) => new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(names);
const uncheckedWords = (checks: readonly SideCheck[]) => t("connectApps.unchecked.some", { what: listedNames(checks.map(({ name }) => name)) });

function CheckAgain({ checks }: { checks: readonly SideCheck[] }) {
  const [busy, setBusy] = useState(false);
  const askAgain = async () => {
    setBusy(true);
    await Promise.all(checks.map((check) => check.askAgain()));
    setBusy(false);
  };
  return (
    <button type="button" className="ca-link ca-again" disabled={busy} onClick={() => void askAgain()}>
      <span aria-hidden={busy || undefined}>{t("connectApps.retry")}</span>
      <span aria-hidden={!busy || undefined}>{t("common.checking")}</span>
    </button>
  );
}

export function UncheckedList({ checks }: { checks: readonly SideCheck[] }) {
  return <EmptyList oneLineEach icon="exclamation-circle" title={uncheckedWords(checks)} hint={<CheckAgain checks={checks} />} />;
}

export function BesideConnected({ unchecked, foundLate }: { unchecked: readonly SideCheck[]; foundLate: string[] }) {
  if (!unchecked.length && !foundLate.length) return null;
  const words = unchecked.length ? uncheckedWords(unchecked) : t("connectApps.alsoConnected", { what: listedNames(foundLate) });
  return <p className="ca-group-beside"><span title={words}>{words}</span>{unchecked.length > 0 && <CheckAgain checks={unchecked} />}</p>;
}

export function Fold({ label, value, forced = false, children, ...rest }: { label: string; value?: string; forced?: boolean; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  const [pressed, setPressed] = useState(false);
  const id = useId();
  const open = pressed || forced;
  return (
    <Group tight {...rest}>
      <button type="button" className="ca-row ca-row-link" data-one="" aria-expanded={open} aria-controls={id} onClick={() => setPressed(!open)}>
        <RowWords name={label} />
        {value && <span className="ca-row-value">{value}</span>}
        <Icon name="chevron-right" size={16} className="ca-row-arrow" />
      </button>
      <div id={id} hidden={!open}>{open && children}</div>
    </Group>
  );
}
