import { Trash2 } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { ownServerHint } from "@/lib/own-mcp-servers";
import type { LocaleKey } from "@/locales";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { Switch } from "@/components/atoms/Switch";
import { RowText, rowCls } from "@/components/molecules/Row";
import type { OwnMcpServerRow } from "../../../../../../packages/shared/own-mcp-servers";
import { McpAppsSwitch } from "./McpAppsSwitch";
import { isRemoteMcpListing, type McpServerListing } from "./mcp-draft";
import { ServerSignIn } from "./ServerSignIn";
import { connectedLabel, failureReason } from "./tool-server-check";
import { hostedOf, type ToolServersPanel } from "./use-tool-servers-panel";

export function ToolServerRow({ server, panel, botName }: { server: McpServerListing; panel: ToolServersPanel; botName: (id: string) => string }) {
  const { busy, signingIn, testing } = panel;
  const hosted = hostedOf(server);
  const result = panel.probe[server.name];
  const auth = isRemoteMcpListing(server) ? server.auth : undefined;
  const canSignIn = isRemoteMcpListing(server) && !server.runsOn
    && (auth === "needs-sign-in" || result?.auth === "required" || ((Boolean(hosted) || Boolean(server.oauth)) && auth !== "signed-in"));
  const where = server.runsOn ? t("mcp.runsOn", { computer: server.runsOn.label })
      : isRemoteMcpListing(server) ? server.url : [server.command, ...server.args].join(" ");
  const keys = isRemoteMcpListing(server) ? server.headerKeys : server.envKeys;
  const oauth = isRemoteMcpListing(server) && server.oauth;
  const saved = [
    keys.length > 0 && t(isRemoteMcpListing(server) ? "mcp.headersSaved" : "mcp.secretsSaved", { keys: keys.join(", ") }),
    oauth && t(oauth.clientSecretConfigured ? "mcp.oauth.savedWithSecret" : "mcp.oauth.saved", { clientId: oauth.clientId }),
  ].filter((line): line is string => Boolean(line));
  const underTest = testing.has(server.name);
  const locked = busy !== null || signingIn !== null || underTest;
  const signInWord = hosted ? t("hostedMcp.connect", { service: hosted.label }) : t("mcp.auth.signIn");
  const signOutWord = hosted ? t("hostedMcp.disconnect", { service: hosted.label }) : t("mcp.auth.signOut");
  const signWords = [signInWord, signOutWord, t("mcp.auth.cancel")];
  const testWords = [t("mcp.test"), t("common.cancel")];
  const fix = !result || result.ok || result.auth === "required" || underTest || signingIn === server.name ? null
    : result.reason === "keys" && isRemoteMcpListing(server) ? "mcp.check.fixKeys"
    : result.reason === "unreachable" || result.reason === "timeout" ? "mcp.check.tryAgain" : null;
  const said = underTest ? <span role="status" data-mcp-testing>{t(testing.get(server.name) && !server.enabled ? "mcp.check.testingOff" : "common.checking")}</span>
    : result && signingIn !== server.name && <span role="status" className={cn("block whitespace-normal", !result.ok && result.auth !== "required" && "text-danger")}>
      {result.auth === "required" ? t("mcp.auth.required") : result.ok ? connectedLabel(result)
        : t(server.enabled ? "mcp.check.failed" : result.saved ? "mcp.check.savedOff" : "mcp.check.failedOff", { reason: failureReason(server, result) })}
    </span>;
  return (
    <div data-hosted-server={hosted?.id} className={cn(rowCls, "flex-col items-stretch gap-0")}>
      <div data-panel-row={`mcp:${server.name}`} className="flex min-h-[30px] items-center gap-x-4 gap-y-2 max-sm:flex-wrap">
        <RowText title={<>{hosted ? hosted.label : server.name}{auth && <span className="text-ink-secondary"> · {t(auth === "signed-in" ? "mcp.auth.signedIn" : "mcp.auth.needsSignIn")}</span>}{server.bot && <span data-mcp-own-bot className="text-ink-secondary"> · {t("mcp.onlyFor", { bot: botName(server.bot) })}</span>}{server.offFor?.length ? <span className="text-ink-secondary"> · {t("mcp.offFor", { bots: server.offFor.map(botName).join(", ") })}</span> : null}</>}
          hint={<>{said || <span className="block truncate">{where}</span>}{saved.map((line) => <span key={line} className="block truncate" title={line}>{line}</span>)}</>} />
        <div className="flex shrink-0 items-center gap-2 max-sm:shrink max-sm:basis-full max-sm:flex-wrap max-sm:justify-end">
          {fix && (
            <Button size="row" disabled={locked} onClick={() => fix === "mcp.check.fixKeys" ? panel.openEditor(server.name, true) : void panel.connect(server.name)}>{t(fix)}</Button>
          )}
          {signingIn === server.name ? (
            <Button size="row" onClick={panel.cancelSignIn}><SteadyLabel words={signWords}>{t("mcp.auth.cancel")}</SteadyLabel></Button>
          ) : canSignIn ? (
            <Button size="row" disabled={locked} onClick={() => void panel.signIn(server)}><SteadyLabel words={signWords}>{signInWord}</SteadyLabel></Button>
          ) : auth === "signed-in" ? (
            <Button size="row" busy={busy === `signout:${server.name}`} disabled={locked} onClick={() => void panel.signOut(server)}><SteadyLabel words={signWords}>{signOutWord}</SteadyLabel></Button>
          ) : null}
          <Button size="row" disabled={locked && !underTest} onClick={() => underTest ? panel.cancelTest(server.name) : void panel.test(server)}>
            <SteadyLabel words={testWords}>{t(underTest ? "common.cancel" : "mcp.test")}</SteadyLabel>
          </Button>
          <Button size="row" disabled={locked} onClick={() => panel.openEditor(server.name)} aria-label={t("mcp.editAria", { name: server.name })}>{t("settings.w6.mcp.edit")}</Button>
          <IconButton size="row" busy={busy === `delete:${server.name}`} disabled={locked} label={t("mcp.removeAria", { name: server.name })} onClick={() => void panel.remove(server)}><Trash2 size={14} /></IconButton>
          <Switch
            checked={server.enabled}
            disabled={locked}
            onCheckedChange={() => panel.toggle(server)}
            aria-label={t("mcp.toggleAria", { name: server.name, state: t(server.enabled ? "mcp.state.off" : "mcp.state.on") })}
          />
        </div>
      </div>
      <McpAppsSwitch server={server} disabled={locked} />
      <ServerSignIn server={server} panel={panel} />
    </div>
  );
}

const ownAuth = (server: OwnMcpServerRow): LocaleKey | undefined =>
  server.signedIn ? "mcp.auth.signedIn" : server.problem === "sign-in" ? "mcp.auth.needsSignIn" : undefined;

export function OwnServerRow({ server, panel }: { server: OwnMcpServerRow; panel: ToolServersPanel }) {
  const { busy, signingIn } = panel;
  const auth = ownAuth(server);
  const signing = signingIn === server.name;
  const failed = !signing && panel.probe[server.name]?.error;
  return (
    <div className={cn(rowCls, "flex-col items-stretch gap-0")}>
      <div data-panel-row={`mcp:${server.name}`} className="flex min-h-[30px] items-center gap-x-4 gap-y-2 max-sm:flex-wrap">
        <RowText title={<>{server.name}{auth && <span className="text-ink-secondary"> · {t(auth)}</span>}</>}
          hint={failed ? <span role="status" className="block whitespace-normal text-danger">{failed}</span> : ownServerHint(server)} />
        {auth && (
          <Button size="row" busy={busy === `signout:${server.name}`} disabled={!signing && (busy !== null || signingIn !== null)}
            onClick={() => signing ? panel.cancelSignIn() : void (server.signedIn ? panel.signOut(server) : panel.signIn(server))}>
            <SteadyLabel words={[t("mcp.auth.cancel"), t("mcp.auth.signOut"), t("mcp.auth.signIn")]}>{t(signing ? "mcp.auth.cancel" : server.signedIn ? "mcp.auth.signOut" : "mcp.auth.signIn")}</SteadyLabel>
          </Button>
        )}
      </div>
      <ServerSignIn server={server} panel={panel} />
    </div>
  );
}
