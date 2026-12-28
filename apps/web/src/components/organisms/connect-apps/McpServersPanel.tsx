import { RefreshCw } from "@/icons";
import { HOSTED_MCP_APPS, type HostedMcpAppId } from "@/lib/hosted-mcp-apps";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useStore } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { NotRefreshed } from "@/components/molecules/LoadFailed";
import { ItemRow, NoteRow } from "@/components/molecules/Row";
import { Card as RowsCard } from "@/components/molecules/RowGroup";
import { HostedAppCard } from "./HostedAppCard";
import { McpServerEditor } from "./McpServerEditor";
import { OwnServerRow, ToolServerRow } from "./ToolServerRow";
import { hostedOf, useToolServersPanel } from "./use-tool-servers-panel";

const NOTHING_YET = "\u00a0";

export function McpServersPanel({ hostedCards, hideHosted = false, noNew = false }: {
  hostedCards?: { shown(id: HostedMcpAppId): boolean };
  hideHosted?: boolean;
  noNew?: boolean;
} = {}) {
  const { state: { bots = [] } } = useStore();
  const panel = useToolServersPanel();
  const { servers, own, busy, error, notice, editing, fixingKeys, loading } = panel;
  if (hostedCards) {
    return <>{HOSTED_MCP_APPS.map((app) => <div key={app.id} className={hostedCards.shown(app.id) ? "contents" : "hidden"}><HostedAppCard app={app} panel={panel} /></div>)}</>;
  }

  const botName = (id: string) => bots.find((bot) => bot.id === id)?.name ?? id;
  const visibleServers = servers?.filter((server) => !hideHosted || !hostedOf(server));
  const editingServer = editing && editing !== "new" ? servers?.find((server) => server.name === editing) : undefined;
  return (
    <section data-mcp-servers aria-labelledby="mcp-servers-title" className="flex flex-col gap-5">
      <RowsCard label={<span id="mcp-servers-title">{t("mcp.title")}</span>} footnote={t("mcp.trustNotice")}
        action={<NotRefreshed of={{ value: servers, failed: Boolean(panel.listFailed), askAgain: panel.ask }} />}>
        <ItemRow title={t("settings.hint.mcp")}>
          <div className="flex shrink-0 items-center gap-2">
            <IconButton size="row" busy={loading} disabled={busy !== null} label={t("mcp.refreshAria")} onClick={() => void panel.ask()}><RefreshCw size={14} /></IconButton>
            <Button size="row" disabled={busy !== null || noNew} onClick={() => panel.openEditor("new")}>{t("apps.mcp.add")}</Button>
          </div>
        </ItemRow>
        {servers === null && (panel.listFailed
          ? <ItemRow title={friendlyError(panel.whyFailed, t("botPanel.sheet.serversError"))}><Button size="row" onClick={() => void panel.ask()}>{t("common.tryAgain")}</Button></ItemRow>
          : <div aria-busy="true" className="invisible"><ItemRow title={NOTHING_YET} hint={NOTHING_YET} /></div>)}
        {visibleServers?.length === 0 && !own.length && <NoteRow>{t("mcp.empty.title")}</NoteRow>}
        {visibleServers?.map((server) => <ToolServerRow key={server.name} server={server} panel={panel} botName={botName} />)}
        {own.map((server) => <OwnServerRow key={server.name} server={server} panel={panel} />)}
        {error && <NoteRow tone="danger">{typeof error === "string" ? error : t(error.key, error.params)}</NoteRow>}
        {notice && <NoteRow><span role="status">{t(notice.key, { ...notice.params, ...(notice.stateKey ? { state: t(notice.stateKey) } : {}) })}</span></NoteRow>}
      </RowsCard>
      {(editing === "new" || editingServer) && (
        <McpServerEditor key={`${editing}${fixingKeys ? ":keys" : ""}`} server={editingServer} fixKeys={fixingKeys} taken={(servers ?? []).map((server) => server.name)} botChoices={bots.filter((bot) => !bot.hidden)}
          saving={busy === "save"} locked={busy !== null} onCancel={panel.closeEditor} onSubmit={(items) => void (editing === "new" ? panel.addServers(items) : panel.saveEdit(items))} />
      )}
    </section>
  );
}
