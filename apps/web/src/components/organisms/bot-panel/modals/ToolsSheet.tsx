import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { useBotMcpServers } from "@/lib/own-mcp-servers";
import { useStore, type Bot } from "@/state/store";
import type { ConnectorScope } from "../../../../../../../packages/shared/connector-scopes";
import { TextArea } from "@/components/atoms/TextArea";
import { Button } from "@/components/atoms/Button";
import { ConnectorGrantPage, ConnectorGrantRows, GRANT_PAGE } from "@/components/organisms/permissions/ConnectorGrantRows";
import { useToolSelection } from "@/components/organisms/permissions/ToolSelectionCard";
import { useBotApps } from "@/components/organisms/connect-apps/useBotApps";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { openKeySettings } from "@/components/organisms/keys/key-focus";
import { Card } from "@/components/molecules/RowGroup";
import { ColRow, NavRow, NoteRow } from "@/components/molecules/Row";
import { SelectRow, SwitchRow } from "@/components/molecules/ControlRows";
import { useSubPage } from "@/components/molecules/sub-page";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export function ToolsSheet({ bot, derived }: { bot: Bot; derived: Derived }) {
  const sub = useSubPage();
  const at = sub.stack?.length ? sub.stack.at(-1)!.id : sub.at;
  const apps = useBotApps(bot);
  const selection = useToolSelection(bot, derived.engine?.driverKind);
  const grantSlugs = apps.connectedSlugs;
  if (at?.startsWith(GRANT_PAGE)) return <ConnectorGrantPage bot={bot} patch={derived.patch} slug={at.slice(GRANT_PAGE.length)} slugs={grantSlugs} />;
  switch (at) {
    case "apps": return <AppLimitsPage bot={bot} derived={derived} apps={apps} />;
    case "grants": return <ConnectorGrantRows bot={bot} patch={derived.patch} slugs={grantSlugs} />;
    case "servers": return <ServersPage bot={bot} patch={derived.patch} />;
    case "selection": return <SelectionPage bot={bot} selection={selection} grok={derived.engine?.driverKind === "grokAgent"} />;
  }
  return (
    <>
      <AppsCard bot={bot} derived={derived} />
      <ToolsCard bot={bot} derived={derived} selection={selection} />
    </>
  );
}

type Apps = ReturnType<typeof useBotApps>;
type Selection = ReturnType<typeof useToolSelection>;

function AppsCard({ bot, derived }: { bot: Bot; derived: Derived }) {
  const { dispatch } = useStore();
  const { open } = useSubPage();
  const { patch, canUseConnectedApps, connectedAppsEnabled, connectorGrantState } = derived;
  const chosen = Object.values(bot.connectorScopes?.apps ?? {}).length;
  const hint = !canUseConnectedApps ? t("botPanel.sheet.appsNoModel")
      : connectedAppsEnabled && connectorGrantState === "partial" ? t("botPanel.sheet.appsSome")
        : connectedAppsEnabled && connectorGrantState === "none" ? t("botPanel.sheet.appsNoTools") : undefined;

  return (
    <Card label={t("botPanel.sheet.apps")} data-sheet-group="apps">
      <SwitchRow
        title={t("botPanel.sheet.appsRow")}
        hint={hint}
        label={t("botPanel.ui.botAccessAppsAllow")}
        checked={connectedAppsEnabled}
        disabled={!connectedAppsEnabled && !canUseConnectedApps}
        onChange={() => patch({ composio: !connectedAppsEnabled })}
      />
      {connectedAppsEnabled && (
        <NavRow
          data-sheet-row="app-limits"
          title={t("botPanel.ui.sheetRowsWhichApps")}
          value={bot.connectorScopes ? t("sheet.rows.appsChosen", { count: chosen }) : t("botPanel.ui.sheetRowsAllApps")}
          onClick={() => open("apps", t("botPanel.ui.sheetRowsWhichApps"))}
        />
      )}
      <NavRow data-sheet-row="add-app" title={t("botPanel.sheet.addApp")} onClick={() => dispatch({ type: "togglePlugins", open: true, surface: "apps" })} />
    </Card>
  );
}

function AppLimitsPage({ bot, derived, apps }: { bot: Bot; derived: Derived; apps: Apps }) {
  const { open } = useSubPage();
  const { patch } = derived;
  const scopes = bot.connectorScopes;
  const limited = scopes !== undefined;
  const slugs = apps.phase === "loading" ? [] : [...new Set([...apps.connectedSlugs, ...Object.keys(scopes?.apps ?? {})])].sort();
  const labels = Object.fromEntries(apps.apps.map((app) => [app.slug, app.label]));
  const grantSlugs = apps.connectedSlugs;
  const setScope = (slug: string, scope: ConnectorScope | null) => {
    const next = { ...scopes?.apps };
    if (scope) next[slug] = scope;
    else delete next[slug];
    patch({ connectorScopes: { apps: next } });
  };
  const levels = [
    { value: "off", label: t("botPanel.ui.botAccessScopesOff"), title: t("botAccess.scopes.offHint") },
    { value: "read", label: t("botPanel.ui.botAccessScopesRead"), title: t("botAccess.scopes.readHint") },
    { value: "write", label: t("botPanel.ui.botAccessScopesReadWrite"), title: t("botAccess.scopes.readWriteHint") },
  ] as const;

  return (
    <>
      <Card>
        <SwitchRow
          title={t("botPanel.sheet.onlyChosen")}
          label={t("botPanel.ui.botAccessScopesLimitLabel")}
          checked={limited}
          onChange={() => patch({ connectorScopes: limited ? null : { apps: {} } })}
        />
      </Card>
      {limited && (
        <Card label={t("botPanel.sheet.apps")} data-sheet-group="app-scopes">
          {apps.phase === "loading" && <NoteRow>{t("common.checking")}</NoteRow>}
          {slugs.length === 0 && apps.phase === "ready" && <NoteRow>{t("botAccess.scopes.empty")}</NoteRow>}
          {slugs.map((slug) => (
            <SelectRow
              key={slug}
              data-sheet-row={`scope:${slug}`}
              title={labels[slug] ?? slug}
              hint={apps.phase !== "ready" || apps.connectedSlugs.includes(slug) ? undefined : t("botPanel.ui.botAccessScopesNotConnected")}
              label={t("botAccess.scopes.accessLabel", { app: labels[slug] ?? slug })}
              value={scopes?.apps[slug] ?? "off"}
              options={levels}
              onChange={(value) => setScope(slug, value === "off" ? null : value)}
            />
          ))}
        </Card>
      )}
      {grantSlugs.length > 0 && (
        <Card>
          <NavRow data-sheet-row="grants" title={t("botPanel.ui.botAccessGrantsHeader")} onClick={() => open("grants", t("botPanel.ui.botAccessGrantsHeader"))} />
        </Card>
      )}
    </>
  );
}

function ToolsCard({ bot, derived, selection }: { bot: Bot; derived: Derived; selection: Selection }) {
  const { open } = useSubPage();
  const { servers, error } = useBotMcpServers(bot, derived.patch);
  const busy = Boolean(bot.busy);
  const serversValue = error && !servers ? t("botPanel.sheet.serversError") : servers === null ? undefined
    : servers.length === 0 ? t("botPanel.ui.sheetRowsNoServers") : t("sheet.rows.serversOn", { on: servers.filter((server) => server.on).length, count: servers.length });

  return (
    <Card label={t("botPanel.ui.sheetRowsTools")} footnote={busy ? t("botAccess.tools.busy") : undefined} data-sheet-group="tools">
      <NavRow data-sheet-row="servers" title={t("connectors.tab.mcp")} value={serversValue} onClick={() => open("servers", t("connectors.tab.mcp"))} />
      <NavRow
        data-sheet-row="selection"
        title={t("botPanel.sheet.toolsRow")}
        hint={selection.saved.ok ? undefined : selection.status}
        value={t(bot.toolScope === undefined ? "botPanel.sheet.toolsAll" : "botPanel.sheet.toolsCustom")}
        onClick={() => open("selection", t("botPanel.sheet.toolsRow"))}
      />
      <ResearchRow bot={bot} patch={derived.patch} />
    </Card>
  );
}

function SelectionPage({ bot, selection, grok }: { bot: Bot; selection: Selection; grok: boolean }) {
  const { saved, draft, fields, parsed, support, unavailable, saving, error, change, clear, save, example, status, empty } = selection;
  const locked = saving || Boolean(bot.busy);
  return (
    <>
      <Card footnote={t(bot.busy ? "botAccess.tools.busy" : "botAccess.tools.description")} data-sheet-group="tools">
        <SelectRow
          data-sheet-row="tool-selection"
          title={t("botPanel.sheet.toolsRow")}
          hint={!saved.ok ? status : saving && !fields.custom ? t("botPanel.ui.botAccessToolsSaving") : undefined}
          label={t("botPanel.ui.botAccessToolsTitle")}
          disabled={locked}
          value={fields.custom ? "custom" : "all"}
          options={[{ value: "all", label: t("botPanel.sheet.toolsAll") }, { value: "custom", label: t("botPanel.sheet.toolsCustom") }]}
          onChange={(value) => (value === "all" ? void clear() : change({ custom: true, onlyListed: true }))}
        />
        {fields.custom && (
          <SwitchRow title={t("botPanel.ui.botAccessToolsOnlyListed")} checked={fields.onlyListed} disabled={locked} onChange={() => change({ onlyListed: !fields.onlyListed })} />
        )}
      </Card>
      {fields.custom && (
        <>
          <Card
            label={t("botPanel.ui.botAccessToolsAllow")}
            footnote={<>
              <span className="block">{t("botAccess.tools.syntax")}</span>
              {grok && <span className="block">{t("botAccess.tools.grok")}</span>}
            </>}
          >
            <ColRow>
              <TextArea
                aria-label={t("botPanel.ui.botAccessToolsAllow")}
                disabled={locked || !fields.onlyListed}
                rows={4}
                spellCheck={false}
                placeholder={example}
                value={fields.allow}
                onValueChange={(allow) => change({ allow })}
              />
            </ColRow>
          </Card>
          <Card label={t("botPanel.ui.botAccessToolsExclude")}>
            <ColRow>
              <TextArea
                aria-label={t("botPanel.ui.botAccessToolsExclude")}
                disabled={locked}
                rows={2}
                spellCheck={false}
                placeholder="mcp:mail:send"
                value={fields.deny}
                onValueChange={(deny) => change({ deny })}
              />
            </ColRow>
          </Card>
          <div className={cn("-mt-2.5 flex items-center justify-end gap-3", phoneApp() ? "px-4" : "px-3.5")}>
            <span role="status" className="mr-auto min-w-0 truncate text-[12px] leading-4 tracking-[0.01em] text-ink-secondary">{saving ? t("botPanel.ui.botAccessToolsSaving") : status}</span>
            <Button size="row" busy={saving} disabled={Boolean(bot.busy) || !draft || !parsed.ok} aria-label={t("botPanel.ui.botAccessToolsSave")} onClick={() => void save()}>
              {t("botPanel.sheet.save")}
            </Button>
          </div>
          {(empty || unavailable || !parsed.ok) && (
            <Card>
              {empty && <NoteRow tone="warn">{t("botAccess.tools.emptyHint")}</NoteRow>}
              {unavailable && <NoteRow tone="danger">{t(support === "mcp" ? "botAccess.tools.nativeUnsupported" : "botAccess.tools.unsupported")}</NoteRow>}
              {!parsed.ok && <NoteRow tone="danger">{parsed.error}</NoteRow>}
            </Card>
          )}
        </>
      )}
      {error && <Card><NoteRow tone="danger">{error}</NoteRow></Card>}
    </>
  );
}

function ServersPage({ bot, patch }: { bot: Bot; patch: Derived["patch"] }) {
  const { dispatch } = useStore();
  const { servers, error, refresh, locked, usesAll, useAll, alsoStartedByItsAi } = useBotMcpServers(bot, patch);

  return (
    <>
      <Card footnote={bot.busy ? t("botPanel.sheet.busy") : alsoStartedByItsAi} data-sheet-group="mcp">
        {servers === null ? (error ? <NavRow drill={false} title={t("botPanel.sheet.serversError")} value={t("botPanel.ui.connectorsActionRetry")} onClick={() => void refresh()} /> : <NoteRow>{t("botPanel.ui.mcpLoading")}</NoteRow>)
          : servers.length === 0 ? <NoteRow>{t("botPanel.sheet.noServers")}</NoteRow>
            : servers.map((server) => (
              <SwitchRow
                key={server.name}
                title={server.name}
                hint={server.ownHint ?? (!server.added?.enabled ? t("botPanel.sheet.serverOff") : server.added.offFor?.includes(bot.id) ? t("botPanel.sheet.serverOffHere") : undefined)}
                label={t("botPanel.ui.botAccessMcpAllow", { name: server.name })}
                checked={server.on}
                disabled={server.locked}
                onChange={server.toggle}
              />
            ))}
        {servers && error && <NavRow drill={false} title={t("common.notRefreshed")} onClick={() => void refresh()} />}
      </Card>
      <Card>
        <NavRow data-sheet-row="add-server" aria-label={t("botPanel.ui.botAccessMcpAdd")} title={t("botPanel.sheet.addServer")} onClick={() => dispatch({ type: "togglePlugins", open: true, surface: "mcp" })} />
        {servers && servers.length > 0 && !usesAll && (
          <NavRow drill={false} data-sheet-row="use-all" disabled={locked} title={t("botPanel.sheet.useAll")} onClick={useAll} />
        )}
      </Card>
    </>
  );
}

function ResearchRow({ bot, patch }: { bot: Bot; patch: Derived["patch"] }) {
  const { state, dispatch } = useStore();
  const hasKey = state.config?.treg?.configured === true;
  const on = bot.xResearch !== false;
  return (
    <>
      <SwitchRow
        data-sheet-row="research"
        title={t("botPanel.sheet.researchRow")}
        hint={hasKey ? undefined : t("botPanel.sheet.researchOnlyX")}
        label={t("botPanel.ui.researchSwitch")}
        checked={on}
        onChange={() => patch({ xResearch: !on })}
      />
      {!hasKey && !phoneApp() && <NavRow data-sheet-row="research-key" title={t("botPanel.sheet.addKey")} onClick={() => dispatch(openKeySettings("treg"))} />}
    </>
  );
}
