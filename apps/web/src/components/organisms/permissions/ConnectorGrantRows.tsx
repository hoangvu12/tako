import { useAppActions } from "@/state/server-data/app-catalog";
import { appLabel } from "@/lib/app-tools";
import { connectorServiceAccess, unknownGrantActions } from "@/lib/connector-grants";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { EFFECT_LABEL, EFFECT_ORDER } from "@/components/organisms/connect-apps/AppAbilities";
import { Card } from "@/components/molecules/RowGroup";
import { CheckRow, SwitchRow } from "@/components/molecules/ControlRows";
import { NavRow, NoteRow } from "@/components/molecules/Row";
import { useSubPage } from "@/components/molecules/sub-page";
import { SearchField } from "@/components/molecules/SearchField";
import { useAppGrant } from "./useAppGrant";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";

type Patch = ReturnType<typeof useBotSettingsDerived>["patch"];

export const GRANT_PAGE = "grant:";

const SEARCH_FROM = 12;

function grantLabel(record: Bot["connectorTools"], app: string, isLost: boolean): string {
  const access = connectorServiceAccess(record, app);
  if (!access.editable) return t("botAccess.grants.custom");
  if (isLost) return t("botAccess.grants.pickAgain");
  if (access.level === "all") return t("botAccess.grants.allTools");
  if (access.level === "none") return t("botAccess.grants.noTools");
  return t("botAccess.grants.toolCount", { count: access.count });
}

function GrantRow({ record, app }: { record: Bot["connectorTools"]; app: string }) {
  const { open } = useSubPage();
  const picked = record?.[app]?.tools;
  const actions = useAppActions(app, Array.isArray(picked)).value;
  const isLost = actions !== null && unknownGrantActions(record, app, actions).length === picked?.length;
  return <NavRow data-sheet-row={`grant:${app}`} title={appLabel(app)} value={grantLabel(record, app, isLost)} onClick={() => open(`${GRANT_PAGE}${app}`, appLabel(app))} />;
}

export function ConnectorGrantRows({ bot, patch, slugs }: { bot: Bot; patch: Patch; slugs: string[] }) {
  const record = bot.connectorTools;
  if (!slugs.length) return <Card><NoteRow>{t("botAccess.grants.noApps")}</NoteRow></Card>;
  return (
    <>
      <Card footnote={t("botAccess.grants.hint")} data-sheet-group="grants">
        {slugs.map((app) => <GrantRow key={app} record={record} app={app} />)}
      </Card>
      {record !== undefined && record !== null && (
        <Card>
          <NavRow drill={false} data-sheet-row="grants-reset" title={t("botAccess.grants.allApps")} onClick={() => patch({ connectorTools: null })} />
        </Card>
      )}
    </>
  );
}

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
              <div className="px-[var(--row-x,8px)] py-[var(--row-y,6px)]">
                <SearchField value={grant.search} onChange={grant.setSearch} label={t("botAccess.grants.search")} />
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
