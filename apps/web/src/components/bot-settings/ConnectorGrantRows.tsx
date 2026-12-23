import { useEffect, useState } from "react";

import { loadAppActions } from "@/lib/app-listings";
import { appLabel } from "@/lib/app-tools";
import { connectorServiceAccess, unknownGrantActions } from "@/lib/connector-grants";
import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { EFFECT_LABEL, EFFECT_ORDER } from "../connect-apps/AppAbilities";
import { Card, CheckRow, NavRow, NoteRow, SwitchRow, useSubPage } from "../ListRows";
import { textFieldCls } from "../ui/GrokDialog";
import { useAppGrant } from "./useAppGrant";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";

type Patch = ReturnType<typeof useBotSettingsDerived>["patch"];

/** The prefix of a page that holds one app's actions, under the exact actions page. */
export const GRANT_PAGE = "grant:";

const SEARCH_FROM = 12;

/** The apps whose saved actions all have names the app no longer knows. */
export function useLostGrants(bot: Bot, apps: readonly string[]): ReadonlySet<string> {
  const deviceId = bot.device?.id ?? THIS_DEVICE;
  const record = bot.connectorTools;
  const [lost, setLost] = useState<ReadonlySet<string>>(new Set());
  const key = apps.join();
  useEffect(() => {
    let alive = true;
    const listed = (key ? key.split(",") : []).filter((app) => Array.isArray(record?.[app]?.tools));
    void Promise.all(listed.map(async (app) => {
      const actions = await loadAppActions(app, deviceId).catch(() => null);
      return actions && unknownGrantActions(record, app, actions).length === record?.[app]?.tools.length ? [app] : [];
    })).then((found) => { if (alive) setLost(new Set(found.flat())); });
    return () => { alive = false; };
  }, [deviceId, key, record]);
  return lost;
}

export function grantLabel(record: Bot["connectorTools"], app: string, lost: ReadonlySet<string>): string {
  const access = connectorServiceAccess(record, app);
  if (!access.editable) return t("botAccess.grants.custom");
  if (lost.has(app)) return t("botAccess.grants.pickAgain");
  if (access.level === "all") return t("botAccess.grants.allTools");
  if (access.level === "none") return t("botAccess.grants.noTools");
  return t("botAccess.grants.toolCount", { count: access.count });
}

/** Exact actions as rows: each connected app with what it may do, a row opening its actions on a page of their own. */
export function ConnectorGrantRows({ bot, patch, slugs }: { bot: Bot; patch: Patch; slugs: string[] }) {
  const { open } = useSubPage();
  const record = bot.connectorTools;
  const lost = useLostGrants(bot, slugs);
  if (!slugs.length) return <Card><NoteRow>{t("botAccess.grants.noApps")}</NoteRow></Card>;
  return (
    <>
      <Card footnote={t("botAccess.grants.hint")} data-sheet-group="grants">
        {slugs.map((app) => (
          <NavRow key={app} data-sheet-row={`grant:${app}`} title={appLabel(app)} value={grantLabel(record, app, lost)} onClick={() => open(`${GRANT_PAGE}${app}`, appLabel(app))} />
        ))}
      </Card>
      {record !== undefined && record !== null && (
        <Card>
          <NavRow drill={false} data-sheet-row="grants-reset" title={t("botAccess.grants.allApps")} onClick={() => patch({ connectorTools: null })} />
        </Card>
      )}
    </>
  );
}

/** One app's actions: all of them with one switch, or each checked on its own, reads, changes and deletes apart. */
export function ConnectorGrantPage({ bot, patch, slug, slugs }: { bot: Bot; patch: Patch; slug: string; slugs: string[] }) {
  const grant = useAppGrant({ bot, patch, app: slug, apps: slugs });
  if (!grant.access.editable) return <Card><NoteRow>{t("botAccess.grants.uneditable")}</NoteRow></Card>;
  return (
    <>
      {grant.needsPicking && <Card><NoteRow tone="warn" data-sheet-row="grant-lost">{t("botAccess.grants.lost", { app: appLabel(slug) })}</NoteRow></Card>}
      <Card data-sheet-group="grant">
        <SwitchRow data-sheet-row="grant-all" title={t("botAccess.grants.allTools")} checked={grant.all} onChange={grant.toggleAll} />
      </Card>
      {grant.failed ? (
        <Card>
          <NoteRow tone="warn">{t("botAccess.grants.loadError")}</NoteRow>
          <NavRow drill={false} title={t("botAccess.grants.retry")} onClick={grant.retry} />
        </Card>
      ) : grant.actions === null ? (
        <Card><NoteRow>{t("botAccess.grants.loading")}</NoteRow></Card>
      ) : grant.actions.length === 0 ? (
        <Card><NoteRow>{t("botAccess.grants.noListing")}</NoteRow></Card>
      ) : (
        <>
          {grant.actions.length > SEARCH_FROM && (
            <Card>
              <div className="px-1 py-0.5">
                <input type="search" className={textFieldCls} placeholder={t("botAccess.grants.search")} aria-label={t("botAccess.grants.search")} value={grant.search} onChange={(event) => grant.setSearch(event.target.value)} />
              </div>
            </Card>
          )}
          {EFFECT_ORDER.map((effect) => {
            const actions = grant.matches.filter((action) => action.effect === effect);
            if (!actions.length) return null;
            const every = grant.all || grant.actions!.every((action) => action.effect !== effect || grant.selected.includes(action.name));
            return (
              <Card key={effect} label={t(EFFECT_LABEL[effect])} data-sheet-group={`grant-${effect}`}>
                {!every && <NavRow drill={false} data-sheet-row={`grant-add-${effect}`} title={t("botAccess.grants.addAll")} onClick={() => grant.addAll(effect)} />}
                {actions.map((action) => (
                  <CheckRow key={action.name} data-sheet-row={`tool:${action.name}`} title={action.label} hint={action.about} checked={grant.all || grant.selected.includes(action.name)}
                    disabled={grant.all} onClick={() => grant.toggle(action.name)} />
                ))}
              </Card>
            );
          })}
          {grant.matches.length === 0 && <Card><NoteRow>{t("botAccess.grants.noMatches")}</NoteRow></Card>}
        </>
      )}
    </>
  );
}
