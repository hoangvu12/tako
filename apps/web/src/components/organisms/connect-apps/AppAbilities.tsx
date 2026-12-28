import { useState } from "react";

import { useAppActions } from "@/state/server-data/app-catalog";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { AppEffect } from "../../../../../../packages/shared/connected-apps";
import { SearchField } from "@/components/molecules/SearchField";
import { TextButton } from "@/components/atoms/TextButton";
import { FoldRow } from "@/components/molecules/Fold";
import { LoadFailed } from "@/components/molecules/LoadFailed";
import { ColRow, NoteRow, rowHintCls, rowTitleCls } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { cn } from "@/lib/cn";
import { formatCount } from "./window-parts";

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
  if (!actions && failed) return <Card className="-mt-3"><LoadFailed askAgain={askAgain}>{t("connectApps.canDo.failed", { name })}</LoadFailed></Card>;
  if (!actions) return count === 0 ? null : <Card data-app-abilities="" className="-mt-3"><FoldRow title={label} value={count === undefined ? undefined : formatCount(count)}><NoteRow aria-busy="true">{t("common.checking")}</NoteRow></FoldRow></Card>;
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
  return (
    <Card data-app-abilities="" className="-mt-3"><FoldRow title={label} value={formatCount(actions.length)}>
      <ColRow>
        {actions.length > SHOWN && <SearchField label={t("connectApps.botsCanDo.search", { name })} value={query} onChange={setQuery} />}
        {groups.map(({ effect, shown }) => (
          <div key={effect} role="group" aria-label={t(EFFECT_LABEL[effect])} data-ability-group={effect} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-x-3 gap-y-1.5">
            <p aria-hidden="true" className={cn(rowHintCls, "col-span-full m-0")}>{t(EFFECT_LABEL[effect])}</p>
            {shown.map((action) => <span key={action.name} data-ability="" className={cn(rowTitleCls, "truncate")} data-tip-clipped={action.label}>{action.label}</span>)}
          </div>
        ))}
        <p role="status" className={cn(rowHintCls, "m-0 empty:hidden")}>{needle && !matches.length ? t("connectApps.noResults", { query: query.trim() }) : null}</p>
        {hidden > 0 && <div><TextButton onClick={() => setWhole(true)} className="-ms-1.5">{t("connectApps.canDo.showMore", { count: hidden })}</TextButton></div>}
      </ColRow>
    </FoldRow></Card>
  );
}
