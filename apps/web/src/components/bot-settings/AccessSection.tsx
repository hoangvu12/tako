import { useState } from "react";
import { browserUnavailableReason } from "@/lib/feature-flags";
import { ChevronDown, ChevronRight, FolderOpen, Plus } from "../../icons";

import { THIS_DEVICE } from "@/lib/device-facts";
import { useStore, type Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { claudeCodeFor, mcpServerLabel, mcpServersForBot, mcpServersOfBot, useMcpServers } from "@/lib/mcp-servers";
import { placeFacts, placeViewFor, usePlaceSeat } from "@/lib/place-view";
import { shortPath } from "@/lib/short-path";
import { isOwnThreadFolder } from "../../../../../packages/shared/thread-folder";
import { useDesktopCapabilities } from "../DesktopCapabilities";
import { Switch } from "../SettingsPrimitives";
import { ProposalStatus } from "./ProposalStatus";
import { ToolSelectionCard } from "./ToolSelectionCard";
import { BotApiCard } from "./BotApiCard";
import { ToolBudgetLine } from "./ToolBudgetLine";
import { useBotApps } from "./useBotApps";
import { ConnectorGrantPage, grantLabel, useLostGrants } from "./ConnectorGrantRows";
import { appLabel } from "@/lib/app-tools";
import { inputCls } from "./field";
import { openKeySettings } from "../keys/key-focus";
import type { ConnectorScope, ConnectorScopes } from "../../../../../packages/shared/connector-scopes";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import { friendlyError } from "@/lib/plain-error";
import { useThisComputerFolderPicker } from "@/lib/other-device";

/**
 * Claude keeps sessions per project folder, so the server pins each task's folder on its first turn. PATCHed directly,
 * not via updateBot: the server validates the path, and a rejected folder must not stick in local state.
 */
export function useWorkingFolder(bot: Pick<Bot, "id" | "cwd">) {
  const { request: api } = useBotEditor();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pickFolder = useThisComputerFolderPicker();
  const canPick = pickFolder !== undefined;

  const save = async (cwd: string | null): Promise<string | null> => {
    setSaving(true);
    setError(null);
    try {
      await api(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ cwd }) });
      setDraft(null);
      return null;
    } catch (e) {
      const message = friendlyError(e);
      setError(message);
      return message;
    } finally {
      setSaving(false);
    }
  };
  const pick = async () => {
    const chosen = await pickFolder?.(bot.cwd);
    if (chosen) void save(chosen);
  };
  return { draft, setDraft, error, saving, canPick, save, pick };
}

export function WorkingFolder({ bot }: { bot: Bot }) {
  const { capabilities } = useDesktopCapabilities();
  const home = capabilities.host.homeDir;
  const { draft, setDraft, error, saving, canPick, save, pick } = useWorkingFolder(bot);
  const task = bot.tasks?.find((t) => t.threadId === bot.threadId);
  const pinned = task?.cwd;
  const pinnedElsewhere = pinned !== undefined && (pinned ?? undefined) !== bot.cwd && !isOwnThreadFolder(pinned, bot.id, bot.threadId);

  return (
    <div className="rounded-xl bg-card p-4">
      <div className="text-[15px] font-medium text-ink">{t("botAccess.folder.title")}</div>
      <div className="mt-0.5 text-[13px] text-ink-secondary">{t("botAccess.folder.description")}</div>
      <ProposalStatus bot={bot} kind="chief" />
      {canPick ? (
        <div className="mt-3 flex items-center gap-2">
          <div className="min-w-0 flex-1 truncate rounded-lg border border-transparent bg-inset px-3 py-2 font-mono text-[13px] text-ink" title={bot.cwd}>
            {bot.cwd ? shortPath(bot.cwd, home) : <span className="text-ink-secondary">{t("botAccess.folder.private")}</span>}
          </div>
          <button onClick={() => void pick()} disabled={saving} className="flex shrink-0 items-center gap-1.5 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover disabled:opacity-50">
            <FolderOpen size={14} /> {t("botAccess.folder.choose")}
          </button>
          {bot.cwd && (
            <button onClick={() => void save(null)} disabled={saving} className="shrink-0 rounded-lg px-2 py-2 text-[13px] text-ink-secondary hover:text-ink disabled:opacity-50">
              {t("botAccess.folder.clear")}
            </button>
          )}
        </div>
      ) : (
        <form
          className="mt-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save((draft ?? bot.cwd ?? "").trim() || null);
          }}
        >
          <input
            className={cn(inputCls, "font-mono text-[13px]")}
            aria-label={t("botAccess.folder.title")}
            placeholder={t("botAccess.folder.placeholder")}
            value={draft ?? bot.cwd ?? ""}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" disabled={saving || draft === null} className="shrink-0 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover disabled:opacity-50">
            {t("botAccess.folder.save")}
          </button>
        </form>
      )}
      {error && <div className="mt-2 text-[12px] text-danger">{error}</div>}
      {pinnedElsewhere && (
        <div className="mt-2 text-[12px] text-ink-secondary">
          {t("botAccess.folder.pinned", { path: pinned ? shortPath(pinned, home) : t("botAccess.folder.home") })}
        </div>
      )}
    </div>
  );
}

/**
 * Absent list = all enabled; the first flip writes an explicit list so servers added later never silently reach this
 * bot.
 */
export function McpServersCard({ bot, patch }: { bot: Bot; patch: (patch: { mcpServers: string[] | null }) => void }) {
  const { state, dispatch } = useStore();
  const { servers: all, claudeCode, error, refresh } = useMcpServers();
  const servers = all ? mcpServersOfBot(all, bot.id, claudeCodeFor(claudeCode, state.instances, bot)) : null;
  const mounted = new Set((servers ? mcpServersForBot(servers, bot.mcpServers, bot.id) : []).map((server) => server.name));
  const usesAll = bot.mcpServers == null;

  const toggle = (name: string) => {
    if (!servers || bot.busy || error) return;
    const current = usesAll ? servers.filter((server) => server.enabled).map((server) => server.name) : [...(bot.mcpServers ?? [])];
    const next = current.includes(name) ? current.filter((item) => item !== name) : [...current, name];
    patch({ mcpServers: next });
  };
  const openPlugins = () => {
    dispatch({ type: "togglePlugins", open: true, surface: "mcp" });
  };

  return (
    <div className="rounded-xl bg-card p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-[15px] font-medium text-ink">{t("connectors.tab.mcp")}</div>
          <div className="mt-0.5 text-[13px] text-ink-secondary">
            {t("botAccess.mcpDescription")}
          </div>
          <ProposalStatus bot={bot} kind="owner" />
        </div>
      </div>
      {error && (
        <div role="alert" className="mt-3 text-[12px] text-danger">
          {t("botAccess.mcpRefreshError")} <button type="button" onClick={() => void refresh()} className="underline">{t("connectors.action.retry")}</button>
        </div>
      )}
      {servers === null ? !error && (
        <div className="mt-3 text-[12px] text-ink-secondary">{t("mcp.loading")}</div>
      ) : servers.length === 0 ? (
        <div className="mt-3 text-[12px] text-ink-secondary">{t("botAccess.mcpEmpty")}</div>
      ) : (
        <div className="mt-3 divide-y divide-transparent overflow-hidden rounded-lg border border-transparent">
          {servers.map((server) => (
            <div key={server.name} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-[13px] text-ink">{mcpServerLabel(server)}</div>
                {server.claudeCode && <div className="text-[12px] text-ink-secondary">{t("botAccess.mcpClaudeCode")}</div>}
                {!server.enabled && <div className="text-[12px] text-ink-secondary">{t("botAccess.mcpDisabled")}</div>}
                {server.enabled && server.offFor?.includes(bot.id) && <div className="text-[12px] text-ink-secondary">{t("mcp.offFor", { bots: bot.name })}</div>}
              </div>
              <Switch
                checked={mounted.has(server.name)}
                disabled={!server.enabled || !!bot.busy || error}
                aria-label={t("botAccess.mcpAllow", { name: mcpServerLabel(server) })}
                onClick={() => toggle(server.name)}
                className="disabled:cursor-not-allowed"
              />
            </div>
          ))}
        </div>
      )}
      <ToolBudgetLine botId={bot.id} busy={!!bot.busy} />
      <div className="mt-3 flex items-center gap-2">
        <button type="button" onClick={openPlugins} className="flex items-center gap-1.5 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover">
          <Plus size={14} /> {t("botAccess.mcpAdd")}
        </button>
        {!usesAll && servers && servers.length > 0 && (
          <button type="button" disabled={!!bot.busy || error} onClick={() => { if (!bot.busy && !error) patch({ mcpServers: null }); }} className="rounded-lg px-2 py-2 text-[13px] text-ink-secondary hover:text-ink disabled:opacity-50">
            {t("botAccess.mcpUseAll")}
          </button>
        )}
      </div>
      {bot.busy && <p className="mt-2 text-[12px] text-ink-secondary">{t("botAccess.mcpBusy")}</p>}
    </div>
  );
}

/** Exact actions per app, each app opening in place. */
export function ConnectorToolsGrants({ bot, patch, slugs }: { bot: Bot; patch: ReturnType<typeof useBotSettingsDerived>["patch"]; slugs: string[] }) {
  const [openApp, setOpenApp] = useState<string | null>(null);
  const lost = useLostGrants(bot, slugs);
  if (!slugs.length) return <div className="mt-3 text-[12px] text-ink-secondary">{t("botAccess.grants.noApps")}</div>;
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[12px] font-medium text-ink">{t("botAccess.grants.header")}</div>
        {bot.connectorTools !== undefined && bot.connectorTools !== null && (
          <button type="button" onClick={() => patch({ connectorTools: null })} className="rounded-md px-2 py-1 text-[12px] text-ink-secondary hover:text-ink">{t("botAccess.grants.allApps")}</button>
        )}
      </div>
      <div className="mt-0.5 text-[12px] text-ink-secondary">{t("botAccess.grants.hint")}</div>
      <div className="mt-2">
        {slugs.map((app) => {
          const open = openApp === app;
          return (
            <div key={app}>
              <button type="button" aria-expanded={open} onClick={() => setOpenApp(open ? null : app)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-control/60">
                {open ? <ChevronDown size={14} className="shrink-0 text-ink-secondary" /> : <ChevronRight size={14} className="shrink-0 text-ink-secondary" />}
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{appLabel(app)}</span>
                <span className="shrink-0 text-[12px] text-ink-secondary">{grantLabel(bot.connectorTools, app, lost)}</span>
              </button>
              {open && <div className="pt-1 pb-3"><ConnectorGrantPage bot={bot} patch={patch} slug={app} slugs={slugs} /></div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ResearchCard({ bot, patch }: { bot: Bot; patch: (patch: { xResearch: boolean }) => void }) {
  const { state, dispatch } = useStore();
  const available = state.config?.treg?.configured === true;
  const on = bot.xResearch !== false;
  const line = !available ? t("research.addKey") : !on ? t("research.off") : t("research.ownOn");
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl bg-card p-4" data-testid="access-x-research">
      <div>
        <div className="text-[15px] font-medium text-ink">{t("research.title")}</div>
        <div className="mt-0.5 text-[13px] text-ink-secondary">{line}</div>
        {!available && (
          <button type="button" className="ui-button mt-2" onClick={() => dispatch(openKeySettings("treg"))}>
            {t("research.openKeys")}
          </button>
        )}
      </div>
      <Switch
        checked={available && on}
        aria-label={t("research.switch")}
        disabled={!available}
        onClick={() => patch({ xResearch: !on })}
        className="disabled:cursor-not-allowed"
      />
    </div>
  );
}

function RecordStepsRow({ on, browserOn, myChrome, onChange }: { on: boolean; browserOn: boolean; myChrome: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-4 border-t border-transparent pt-3">
      <div>
        <div className="text-[14px] font-medium text-ink">{t("botAccess.recordSteps.title")}</div>
        <div className="mt-0.5 text-[13px] text-ink-secondary">
          {!browserOn ? t("botAccess.recordSteps.needsBrowser") : on ? t("botAccess.recordSteps.on") : t("botAccess.recordSteps.off")}
          {browserOn && on && myChrome ? ` ${t("botAccess.recordSteps.myChrome")}` : ""}
        </div>
      </div>
      <Switch
        checked={on && browserOn}
        aria-label={t("botAccess.recordSteps.title")}
        disabled={!browserOn}
        onClick={() => onChange(!on)}
        className="disabled:cursor-not-allowed"
      />
    </div>
  );
}

/**
 * A bot's own VPS server. PATCHed directly, not via updateBot: the server refuses
 * a move while the bot's computer still lives on the old host.
 */
export function VpsAliasField({ bot }: { bot: Bot }) {
  const { request: api } = useBotEditor();
  const { state } = useStore();
  const defaultAlias = state.config?.vps?.sshAlias ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set when the old server could not be reached: the move went ahead, and this says what may be left there.
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (alias: string | null) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api<{ notice?: string }>(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ vpsAlias: alias }) });
      setNotice(saved?.notice ?? null);
      setDraft(null);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setSaving(false);
    }
  };
  const value = draft ?? bot.vpsAlias ?? "";
  return (
    <div className="mt-3 rounded-lg bg-inset p-3">
      <div className="text-[13px] text-ink">{t("botAccess.cloud.server")}</div>
      <div className="mt-0.5 text-[12px] text-ink-secondary">
        {defaultAlias
          ? t("botAccess.cloud.serverDefault", { alias: defaultAlias })
          : t("botAccess.cloud.serverNoDefault")}
      </div>
      <form
        className="mt-2 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save(value.trim() || null);
        }}
      >
        <input
          className={cn(inputCls, "font-mono text-[13px]")}
          placeholder={defaultAlias || t("botAccess.cloud.serverPlaceholder")}
          value={value}
          aria-label={t("botAccess.cloud.server")}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button
          type="submit"
          disabled={saving || draft === null}
          className="shrink-0 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover disabled:opacity-50"
        >
          {t("botAccess.cloud.serverSave")}
        </button>
      </form>
      {error && <div className="mt-2 text-[12px] text-danger">{error}</div>}
      {notice && <div role="status" className="mt-2 break-words text-[12px] text-ink-secondary">{notice}</div>}
    </div>
  );
}

/** A saved bot's own server, offered wherever the person picks where it works: before any server is named the cloud row
 * cannot be chosen, so the field shows whatever the bot's place is. */
export function BotServerField({ bot }: { bot: Bot }) {
  const { draft } = useBotEditor();
  if (draft || bot.yourAccess === "view") return null;
  return <VpsAliasField bot={bot} />;
}

export function CloudPreference({ bot, patch }: { bot: Bot; patch: ReturnType<typeof useBotSettingsDerived>["patch"] }) {
  const { draft } = useBotEditor();
  if (bot.computer && bot.computer !== "cloud") return null;
  return (
    <>
      {!bot.computer && (
        <div className="mt-3 text-[12px] leading-relaxed text-ink-secondary">
          <span className="font-medium text-ink">{t("botAccess.cloud.autoTitle")}</span>{" "}
          {t("botAccess.cloud.autoDescription")}
        </div>
      )}
      {/* A saved bot only: a new bot starts on the default server, and new-bot defaults never name one. */}
      {!draft && <VpsAliasField bot={bot} />}
      {!bot.computer && (
        <div className="mt-3 flex items-center justify-between gap-4 rounded-lg bg-inset px-3 py-2.5">
          <div className="min-w-0">
            <div className="text-[13px] text-ink">{t("botAccess.cloud.startVps")}</div>
            <div className="mt-0.5 text-[12px] text-ink-secondary">
              {t("botAccess.cloud.startVpsDescription")}
            </div>
          </div>
          <Switch
            checked={bot.autoStartVps !== false}
            aria-label={t("botAccess.cloud.startVps")}
            onClick={() => patch({ autoStartVps: bot.autoStartVps === false })}
          />
        </div>
      )}
    </>
  );
}

export type AccessPart = "worksOn" | "folder" | "apps" | "phone" | "xResearch" | "mcp" | "tools" | "browser" | "webhooks" | "always";

export function AccessSection({
  bot,
  derived,
  parts,
}: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  parts?: readonly AccessPart[];
}) {
  const { draft } = useBotEditor();
  const { state, dispatch } = useStore();
  const {
    patch,
    canUseConnectedApps,
    connectedAppsEnabled,
    connectorGrantState,
    canUseBrowser,
    desktopBrowser,
    browserBlockedOnWindows,
    browserFeature,
    browserAllowed,
    browserEnabled,
  } = derived;
  const browserInstallable = state.config?.browserEngine?.installable === true;
  const { capabilities } = useDesktopCapabilities();
  const placeSeat = usePlaceSeat(capabilities.host?.platform ?? "other");
  const worksOn = placeViewFor(placeFacts({
    bot, place: bot.computer ?? "auto", seat: placeSeat, config: state.config, instances: state.instances,
  }));
  const apps = useBotApps(bot);
  const inventoryReady = apps.phase === "ready";
  const connectedSlugs = apps.connectedSlugs;
  const appLabels = Object.fromEntries(apps.apps.map((app) => [app.slug, app.label]));

  const webhooks = state.webhooks.filter((webhook) => webhook.botId === bot.id);
  const alwaysAllow = bot.alwaysAllow ?? [];
  const shows = (part: AccessPart) => !parts || parts.includes(part);

  return (
    <div className="flex flex-col gap-4">
      {shows("worksOn") && <div className="rounded-xl bg-card p-4" data-testid="access-works-on">
        <div className="text-[15px] font-medium text-ink">{t("access.worksOn", { name: bot.name, short: worksOn.short })}</div>
        <ProposalStatus bot={bot} kind="owner" />
        <button
          type="button"
          onClick={() => {
            dispatch({ type: "toggleSettings", open: false });
            dispatch({ type: "toggleComputer", open: true });
          }}
          className="mt-3 rounded-lg bg-control px-3 py-1.5 text-[13px] text-ink hover:bg-raised-hover"
        >
          {t("place.action.openComputerPanel")}
        </button>
        <CloudPreference bot={bot} patch={patch} />
      </div>}

      {shows("folder") && <WorkingFolder bot={bot} />}

      {shows("apps") && <div className="rounded-xl bg-card p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-[15px] font-medium text-ink">{t("botAccess.apps.title")}</div>
            <div className="mt-0.5 text-[13px] text-ink-secondary">
              {!canUseConnectedApps
                  ? t("botAccess.apps.modelUnsupported")
                  : connectedAppsEnabled
                    ? connectorGrantState === "partial"
                      ? t("botAccess.apps.partial")
                      : connectorGrantState === "none"
                        ? t("botAccess.apps.none")
                        : t("botAccess.apps.enabled")
                    : t("botAccess.apps.disabled")}
            </div>
            <ProposalStatus bot={bot} kind="owner" />
          </div>
          <Switch
            checked={connectedAppsEnabled}
            aria-label={t("botAccess.apps.allow")}
            disabled={!connectedAppsEnabled && !canUseConnectedApps}
            onClick={() => patch({ composio: !connectedAppsEnabled })}
            title={
              !connectedAppsEnabled && !canUseConnectedApps
                  ? t("botAccess.apps.modelUnsupportedShort")
                  : undefined
            }
            className="disabled:cursor-not-allowed"
          />
        </div>
        {connectedAppsEnabled && inventoryReady && (
          <>
            {!draft && <ConnectorScopesControl connectedSlugs={connectedSlugs} labels={appLabels} scopes={bot.connectorScopes} onChange={(connectorScopes) => patch({ connectorScopes })} />}
            <ConnectorToolsGrants key={bot.device?.id ?? THIS_DEVICE} bot={bot} patch={patch} slugs={connectedSlugs} />
          </>
        )}
        {connectedAppsEnabled && (
          <button
            type="button"
            onClick={() => {
              dispatch({ type: "togglePlugins", open: true, surface: "apps" });
            }}
            className="mt-3 flex items-center gap-1.5 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover"
          >
            <Plus size={14} /> {t("botAccess.connectApp")}
          </button>
        )}
      </div>}

      {shows("mcp") && <McpServersCard bot={bot} patch={patch} />}
      {shows("tools") && <ToolSelectionCard key={bot.id} bot={bot} engineKind={derived.engine?.driverKind} />}

      {shows("browser") && browserFeature && <div className="rounded-xl bg-card p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-[15px] font-medium text-ink">{t("botAccess.browser.title")}</div>
            <div className="mt-0.5 text-[13px] text-ink-secondary">
              {!desktopBrowser
                ? browserBlockedOnWindows && !browserInstallable
                  ? t("botAccess.browser.windowsUnavailable")
                  : browserUnavailableReason(state.config)
                : !browserFeature
                  ? t("botAccess.browser.disabledInSettings")
                  : !canUseBrowser
                    ? t("botAccess.browser.modelUnsupported")
                    : bot.computer === "off"
                      ? t("botAccess.browser.off")
                      : browserEnabled
                        ? t("botAccess.browser.enabled")
                        : t("botAccess.browser.disabled")}
            </div>
            <ProposalStatus bot={bot} kind="owner" />
          </div>
          <Switch
            checked={browserEnabled && bot.computer !== "off"}
            aria-label={t("botAccess.browser.allow")}
            disabled={
              bot.computer === "off" ||
              (!browserEnabled && ((!desktopBrowser && !browserInstallable) || !browserFeature || !canUseBrowser))
            }
            onClick={() => patch({ browser: !browserAllowed })}
            title={bot.computer === "off" ? t("botAccess.browser.offShort") : undefined}
            className="disabled:cursor-not-allowed"
          />
        </div>
        {!draft && (
          <RecordStepsRow
            on={bot.recordBrowserSteps === true}
            browserOn={browserEnabled && bot.computer !== "off"}
            myChrome={state.config?.browserEngine?.myChrome === true && (state.config?.browserProfiles ?? []).some((profile) => profile.id === bot.browserProfile && profile.browser === "chrome")}
            onChange={(recordBrowserSteps) => patch({ recordBrowserSteps })}
          />
        )}
      </div>}

      {!draft && shows("xResearch") && <ResearchCard bot={bot} patch={patch} />}

      {!draft && shows("webhooks") && <BotApiCard bot={bot} />}

      {!draft && shows("webhooks") && <div className="rounded-xl bg-card p-4">
        <div className="text-[15px] font-medium text-ink">{t("botAccess.webhooks.title")}</div>
        <div className="mt-0.5 text-[13px] text-ink-secondary">{t("botAccess.webhooks.description")}</div>
        <ProposalStatus bot={bot} kind="owner" />
        {webhooks.length === 0 ? (
          <div className="mt-3 text-[12px] text-ink-secondary">{t("botAccess.webhooks.empty")}</div>
        ) : (
          <div className="mt-3 divide-y divide-transparent overflow-hidden rounded-lg border border-transparent">
            {webhooks.map((webhook) => (
              <div key={webhook.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{webhook.name}</span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                    webhook.enabled ? "bg-accent/15 text-accent-text" : "bg-control text-ink-secondary",
                  )}
                >
                  {webhook.enabled ? t("botAccess.webhooks.active") : t("botAccess.webhooks.paused")}
                </span>
                <span className="shrink-0 text-[12px] tabular-nums text-ink-secondary">
                  {t("botAccess.webhooks.deliveries", { count: webhook.deliveryCount })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>}

      {!draft && shows("always") && <div className="rounded-xl bg-card p-4">
        <div className="text-[15px] font-medium text-ink">{t("botAccess.always.title")}</div>
        <div className="mt-0.5 text-[13px] text-ink-secondary">{t("botAccess.always.description")}</div>
        <ProposalStatus bot={bot} kind="owner" />
        {alwaysAllow.length === 0 ? (
          <div className="mt-3 text-[12px] text-ink-secondary">{t("botAccess.always.empty")}</div>
        ) : (
          <div className="mt-3 divide-y divide-transparent overflow-hidden rounded-lg border border-transparent">
            {alwaysAllow.map((entry) => (
              <div key={entry} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink">{entry}</span>
                <button
                  type="button"
                  aria-label={t("botAccess.always.remove", { entry })}
                  onClick={() => patch({ alwaysAllow: alwaysAllow.filter((key) => key !== entry) })}
                  className="shrink-0 rounded-md px-2 py-1 text-[12px] text-ink-secondary hover:bg-danger/10 hover:text-danger"
                >
                  {t("botAccess.always.removeButton")}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>}

    </div>
  );
}

function ConnectorScopesControl({ connectedSlugs, labels = {}, scopes, onChange }: {
  connectedSlugs: string[];
  /** display names by slug; a slug without one shows as itself */
  labels?: Record<string, string>;
  scopes: ConnectorScopes | undefined;
  onChange: (scopes: ConnectorScopes | null) => void;
}) {
  const limited = scopes !== undefined;
  const slugs = [...new Set([...connectedSlugs, ...Object.keys(scopes?.apps ?? {})])].sort();
  const setScope = (slug: string, scope: ConnectorScope | null) => {
    const apps = { ...scopes?.apps };
    if (scope) apps[slug] = scope;
    else delete apps[slug];
    onChange({ apps });
  };
  return <div className="mt-3">
    <div className="flex items-center justify-between gap-4">
      <div className="text-[13px] text-ink-secondary">
        {limited ? t("botAccess.scopes.limited") : t("botAccess.scopes.unlimited")}
      </div>
      <Switch checked={limited} aria-label={t("botAccess.scopes.limitLabel")} onClick={() => onChange(limited ? null : { apps: {} })} />
    </div>
    {limited && <div className="mt-2 flex flex-col divide-y divide-transparent rounded-lg bg-inset">
      {!slugs.length && <div className="px-3 py-2 text-[12px] text-ink-secondary">{t("botAccess.scopes.empty")}</div>}
      {slugs.map((slug) => <div key={slug} className="flex flex-wrap items-center justify-between gap-3 px-3 py-1.5">
        <span className="min-w-0 text-[13px] text-ink">{labels[slug] ?? slug}{!connectedSlugs.includes(slug) && <span className="ml-2 text-[11px] text-ink-secondary">{t("botAccess.scopes.notConnected")}</span>}</span>
        <div className="flex shrink-0 gap-0.5 rounded-md bg-card p-0.5" role="group" aria-label={t("botAccess.scopes.accessLabel", { app: slug })}>
          {([[null, t("botAccess.scopes.off"), t("botAccess.scopes.offHint")], ["read", t("botAccess.scopes.read"), t("botAccess.scopes.readHint")], ["write", t("botAccess.scopes.readWrite"), t("botAccess.scopes.readWriteHint")]] as const).map(([value, label, hint]) =>
            <button key={label} type="button" title={hint} aria-pressed={(scopes?.apps[slug] ?? null) === value} onClick={() => setScope(slug, value)}
              className={cn("rounded px-2 py-0.5 text-[12px] font-medium", (scopes?.apps[slug] ?? null) === value ? "bg-raised text-ink" : "text-ink-secondary hover:text-ink")}>{label}</button>)}
        </div>
      </div>)}
    </div>}
  </div>;
}
