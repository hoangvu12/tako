import { useEffect, useId, useState } from "react";

import { loadAppActions } from "@/lib/app-listings";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { AppActionListing, AppEffect, AppListing } from "../../../../../packages/shared/connected-apps";
import { Icon } from "../Icon";

export const EFFECT_ORDER: readonly AppEffect[] = ["read", "write", "delete"];
export const EFFECT_LABEL: Record<AppEffect, LocaleKey> = {
  read: "connectApps.effect.read", write: "connectApps.effect.write", delete: "connectApps.effect.delete",
};

const SHOWN = 12;

/** What an app can do, in its own words, with reads, changes and deletes apart. A long list opens on its first rows. */
export function AppAbilities({ listing }: { listing: AppListing }) {
  const [actions, setActions] = useState<AppActionListing[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [whole, setWhole] = useState(false);
  const listId = useId();
  useEffect(() => {
    let alive = true;
    setFailed(false);
    loadAppActions(listing.id).then((found) => { if (alive) setActions(found); }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [listing.id, tries]);
  if (failed) {
    return (
      <p className="ca-notice" role="alert">
        {t("connectApps.canDo.failed", { name: listing.label })}{" "}
        <button type="button" className="ca-link" onClick={() => setTries((count) => count + 1)}>{t("connectApps.retry")}</button>
      </p>
    );
  }
  if (!actions?.length) return null;
  const needle = query.trim().toLowerCase();
  const matches = needle ? actions.filter((action) => `${action.label} ${action.about}`.toLowerCase().includes(needle)) : actions;
  let budget = needle || whole ? Infinity : SHOWN;
  const groups = EFFECT_ORDER.map((effect) => {
    const all = matches.filter((action) => action.effect === effect);
    const shown = all.slice(0, Math.max(0, budget));
    budget -= shown.length;
    return { effect, shown };
  }).filter((group) => group.shown.length > 0);
  const hidden = matches.length - groups.reduce((sum, group) => sum + group.shown.length, 0);
  return (
    <section className="ca-card" data-app-abilities="">
      <button type="button" className="ca-card-row ca-abilities-toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
        <span>{t("connectApps.canDo", { name: listing.label })}</span>
        <span className="ca-abilities-count">{actions.length}</span>
        <Icon name="chevron-down" size={14} />
      </button>
      <div className="ca-abilities-fold" data-open={open ? "" : undefined} inert={!open}>
        <div id={listId} className="ca-abilities">
          {actions.length > SHOWN && (
            <div className="ca-card-row">
              <input type="search" className="ca-abilities-search" value={query} onChange={(event) => setQuery(event.target.value)}
                placeholder={t("connectApps.canDo.searchPlaceholder", { name: listing.label })} aria-label={t("connectApps.canDo.searchPlaceholder", { name: listing.label })} />
            </div>
          )}
          {groups.map(({ effect, shown }) => (
            <div key={effect} role="group" aria-label={t(EFFECT_LABEL[effect])} data-ability-group={effect}>
              <p className="ca-card-row ca-abilities-label" aria-hidden="true">{t(EFFECT_LABEL[effect])}</p>
              {shown.map((action) => <div key={action.name} className="ca-card-row" data-ability=""><span data-tip-clipped={action.label}>{action.label}</span></div>)}
            </div>
          ))}
          <p role="status" className="ca-card-row ca-abilities-label empty:hidden">{needle && !matches.length ? t("connectApps.noResults", { query: query.trim() }) : null}</p>
          {hidden > 0 && (
            <div className="ca-card-row ca-abilities-foot">
              <button type="button" className="ca-link" onClick={() => setWhole(true)}>{t("connectApps.canDo.showMore", { count: hidden })}</button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
