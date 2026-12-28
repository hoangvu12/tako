import { hostedConnections, type HostedApp } from "@/lib/hosted-mcp-apps";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useStore } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { openBotSettings } from "@/components/organisms/bot-panel/panel-link";
import { ColRow, ItemRow, NavRow, NoteRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { closeConnectApps } from "./open";
import { ServerSignIn } from "./ServerSignIn";
import { hostedOf, type ToolServersPanel } from "./use-tool-servers-panel";

export function HostedAppCard({ app, panel }: { app: HostedApp; panel: ToolServersPanel }) {
  const { state, dispatch } = useStore();
  const { servers, busy, error, loading, signingIn, cardFailure } = panel;
  const server = servers?.find((listed) => hostedOf(listed) === app);
  const connected = Boolean(servers && hostedConnections(servers)[app.id]);
  const result = server && panel.probe[server.name];
  const failed = error || (servers === null && panel.whyFailed ? friendlyError(panel.whyFailed) : null) || (cardFailure?.id === app.id ? cardFailure.message : null) || (result && !result.ok ? result.error : null);
  const pending = loading || busy !== null || signingIn !== null;
  const signing = server !== undefined && signingIn === server.name;
  const mine = busy === `hosted:${app.id}` || signing || (server !== undefined && busy === `signout:${server.name}`);
  const act = () => void (servers === null ? panel.ask() : connected && server ? panel.signOut(server, app) : panel.connectHosted(app));
  return (
    <div data-app-tile={app.id} className="contents">
      <Card label={connected ? t("connectApps.accounts") : undefined}>
        <ItemRow title={connected ? t("apps.connected") : t("connectors.card.signInTo", { label: app.label })} hint={t(app.notice)}>
          {signing ? <Button size="row" className="min-w-[124px]" onClick={panel.cancelSignIn}>{t("mcp.auth.cancel")}</Button>
            : <Button look={connected ? "quiet" : "primary"} size="row" className="min-w-[124px]" busy={pending && (mine || loading)} disabled={pending}
              aria-label={t(connected ? "hostedMcp.disconnect" : "hostedMcp.connect", { service: app.label })} onClick={act}>{t(servers === null && !loading ? "connectApps.retry" : connected ? "connectors.disconnect" : "connectors.action.connect")}</Button>}
        </ItemRow>
        {failed && <NoteRow tone="danger">{typeof failed === "string" ? failed : t(failed.key, failed.params)}</NoteRow>}
        {signing && <ColRow><ServerSignIn server={server} panel={panel} /></ColRow>}
      </Card>
      <Card label={t("hostedMcp.access")} data-hosted-access="">
        <NoteRow>{t("hostedMcp.accessHint")}</NoteRow>
        {(state.bots ?? []).filter((bot) => !bot.hidden).map((bot) => (
          <NavRow key={bot.id} title={t("hostedMcp.botSettings", { name: bot.name })} onClick={() => { closeConnectApps(); openBotSettings(dispatch, "access", { botId: bot.id, page: "mcp" }); }} />
        ))}
      </Card>
    </div>
  );
}
