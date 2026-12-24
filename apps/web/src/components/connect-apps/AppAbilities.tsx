import { useEffect, useState } from "react";

import { loadAppActions } from "@/lib/app-listings";
import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import type { LocaleKey } from "@/locales";
import type { AppActionListing, AppEffect } from "../../../../../packages/shared/connected-apps";
import { Pill } from "./AppRow";
import { ActionRow } from "./detail-kit";
import { Fold, formatCount, Group } from "./window-parts";

export const EFFECT_ORDER: readonly AppEffect[] = ["read", "write", "delete"];
export const EFFECT_LABEL: Record<AppEffect, LocaleKey> = {
  read: "connectApps.effect.read", write: "connectApps.effect.write", delete: "connectApps.effect.delete",
};

const SHOWN = 12;

/** What bots can do with an app: one folded line with its count, opening to a search and the list. */
export function AppAbilities({ app, name }: { app: string; name: string }) {
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const [actions, setActions] = useState<AppActionListing[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [query, setQuery] = useState("");
  const [whole, setWhole] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    loadAppActions(app, device).then((found) => { if (alive) setActions(found); }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [app, device, tries]);
  if (failed) {
    return (
      <Group tight>
        <ActionRow name={<span role="alert">{t("connectApps.canDo.failed", { name })}</span>}><Pill label={t("connectApps.retry")} onClick={() => setTries((count) => count + 1)} /></ActionRow>
      </Group>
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
  const searchLabel = t("connectApps.botsCanDo.search", { name });
  return (
    <Fold label={t("connectApps.botsCanDo", { name })} value={formatCount(actions.length)} data-app-abilities="">
      <div className="ca-abilities">
        {actions.length > SHOWN && <input type="search" className="ca-input" value={query} placeholder={searchLabel} aria-label={searchLabel} onChange={(event) => setQuery(event.target.value)} />}
        {groups.map(({ effect, shown }) => (
          <div key={effect} role="group" aria-label={t(EFFECT_LABEL[effect])} data-ability-group={effect}>
            <p aria-hidden="true">{t(EFFECT_LABEL[effect])}</p>
            {shown.map((action) => <span key={action.name} data-ability="" data-tip-clipped={action.label}>{action.label}</span>)}
          </div>
        ))}
        <p role="status">{needle && !matches.length ? t("connectApps.noResults", { query: query.trim() }) : null}</p>
        {hidden > 0 && <button type="button" className="ca-link" onClick={() => setWhole(true)}>{t("connectApps.canDo.showMore", { count: hidden })}</button>}
      </div>
    </Fold>
  );
}
