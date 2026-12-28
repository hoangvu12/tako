import { useState } from "react";

import { useAppActions } from "@/state/server-data/app-catalog";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { AppEffect } from "../../../../../../packages/shared/connected-apps";
import { Pill } from "./AppRow";
import { ActionRow } from "./detail-kit";
import { Fold, formatCount, Group } from "./window-parts";

export const EFFECT_ORDER: readonly AppEffect[] = ["read", "write", "delete"];
export const EFFECT_LABEL: Record<AppEffect, LocaleKey> = {
  read: "connectApps.effect.read", write: "connectApps.effect.write", delete: "connectApps.effect.delete",
};

const SHOWN = 12;

export function AppAbilities({ app, name, count }: { app: string; name: string; count?: number }) {
  const { value: actions, failed, askAgain } = useAppActions(app);
  const [query, setQuery] = useState("");
  const [whole, setWhole] = useState(false);
  const label = t("connectApps.botsCanDo", { name });
  if (!actions && failed) {
    return (
      <Group tight>
        <ActionRow name={<span role="alert">{t("connectApps.canDo.failed", { name })}</span>}><Pill label={t("connectApps.retry")} onClick={() => void askAgain()} /></ActionRow>
      </Group>
    );
  }
  if (!actions) return count === 0 ? null : <Fold label={label} value={count === undefined ? undefined : formatCount(count)} data-app-abilities=""><p className="ca-loading" aria-busy="true">{t("common.checking")}</p></Fold>;
  if (!actions.length) return null;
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
    <Fold label={label} value={formatCount(actions.length)} data-app-abilities="">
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
