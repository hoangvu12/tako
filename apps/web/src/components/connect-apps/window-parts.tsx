import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { activeLocale, t } from "@/lib/i18n";
import { Icon, type IconName } from "../Icon";
import { RowWords } from "./AppRow";
import { CATEGORY_LABEL, type Category } from "./catalog";
import type { AppListPage } from "./open";

export const formatCount = (count: number) => new Intl.NumberFormat(activeLocale()).format(count);

/** A card of rows under its small heading; `tight` sits closer to the card above, which it belongs to. */
export function Group({ title, tight = false, children, ...rest }: { title?: string; tight?: boolean; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  const id = useId();
  return (
    <section className="ca-group" data-tight={tight ? "" : undefined} aria-labelledby={title ? id : undefined} {...rest}>
      {title && <h3 id={id} className="ca-group-title">{title}</h3>}
      <div className="ca-card">{children}</div>
    </section>
  );
}

const samePage = (a: AppListPage, b: AppListPage | null) => b !== null && a.kind === b.kind && (a.kind !== "category" || a.category === (b as { category?: Category }).category);

export function AppsRail({ at, connected, total, categories, onPick, onTemplates }: {
  at: AppListPage | null;
  /** null while the connected apps can't be read. */
  connected: number | null;
  total: number;
  categories: ReadonlyArray<{ category: Category; count: number }>;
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
      {item({ kind: "home" }, t("connectApps.yourApps"), connected ?? undefined, "plug")}
      {item({ kind: "popular" }, t("connectApps.popular"), undefined, "star")}
      {item({ kind: "all" }, t("connectApps.allApps"), total, "layout-grid")}
      <div role="group" aria-labelledby="ca-rail-categories" className="settings-nav-group">
        <p id="ca-rail-categories" className="settings-nav-label">{t("connectApps.categories")}</p>
        {categories.map(({ category, count }) => item({ kind: "category", category }, t(CATEGORY_LABEL[category]), count))}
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
  total: number;
  onQuery: (query: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const label = t("connectApps.searchApps", { count: formatCount(total) });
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

/** What a list says when it has no rows of its own. */
export function EmptyList({ icon, title, hint }: { icon?: IconName; title: string; hint: string }) {
  return (
    <div className="ca-empty">
      {icon && <span className="ca-empty-mark" aria-hidden="true"><Icon name={icon} size={16} /></span>}
      <strong>{title}</strong>
      <span>{hint}</span>
    </div>
  );
}

/** A card folded to its one line; `forced` holds it open while something inside is under way. */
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

/** The thin thumb, in a component of its own: it moves on every scroll frame and the window around it never renders for it. */
export function ScrollThumb({ scroller, page }: { scroller: React.RefObject<HTMLDivElement | null>; page: string }) {
  const thumb = useScrollThumb(scroller, page);
  if (!thumb) return null;
  return (
    <div role="presentation" className="ca-scrollbar" data-scrolling={thumb.scrolling ? "" : undefined}>
      <div style={{ top: thumb.top, height: thumb.height }} />
    </div>
  );
}

function useScrollThumb(scroller: React.RefObject<HTMLDivElement | null>, key: string) {
  const [thumb, setThumb] = useState<{ top: number; height: number; scrolling: boolean } | null>(null);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const measure = (scrolling: boolean) => {
      const { scrollHeight, clientHeight, scrollTop } = element;
      if (scrollHeight <= clientHeight + 1) { setThumb(null); return; }
      const track = clientHeight - 6;
      const height = Math.max(20, (clientHeight / scrollHeight) * track);
      setThumb({ top: (scrollTop / (scrollHeight - clientHeight)) * (track - height), height, scrolling });
    };
    const onScroll = () => {
      measure(true);
      clearTimeout(timer);
      timer = setTimeout(() => measure(false), 800);
    };
    measure(false);
    element.addEventListener("scroll", onScroll, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure(false));
    observer?.observe(element);
    if (element.firstElementChild) observer?.observe(element.firstElementChild);
    return () => {
      clearTimeout(timer);
      element.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, [scroller, key]);
  return thumb;
}

