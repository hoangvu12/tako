import { useState, type ReactNode } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { importFirst, previousOpenAt } from "@/lib/import-first";
import { ChevronRight } from "@/icons";
import { useStore, type Bot } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { useLogins } from "@/state/server-data/logins";
import { useSavedSecrets } from "@/state/server-data/saved-secrets";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { ADVANCED_PAGES, type AdvancedPage } from "@/lib/open-settings";
import { t, tPreferred, tOptional } from "@/lib/i18n";
import { RELEASES_URL, appVersion, openExternalLink } from "@/lib/app-links";
import { DESKTOP_AREAS, useReleases } from "@/lib/release-notes";
import { phoneAppEnabled } from "@/lib/feature-flags";
import { setColorUserBubbles, useColorUserBubbles } from "@/lib/user-bubble-preference";
import { resolveSkin } from "@/lib/skins";
import { setDressUp, useDressUp } from "@/lib/halloween-dress";
import type { LocaleKey } from "@/locales";
import { productName } from "@/lib/brand";
import { AboutDialog } from "./AboutDialog";
import { AppVersionRow, showsOtherServer, UpdateRow } from "./AppVersionRow";
import { Pressable } from "@/components/atoms/Pressable";
import { Button } from "@/components/atoms/Button";
import { WhatsNewDialog } from "@/components/organisms/app-frame/WhatsNewDialog";
import { AdminOnly } from "./AdminOnly";
import { AmbientRows } from "./AmbientSettingsRows";
import { BotDefaultsRows } from "@/components/organisms/bot-panel/SettingsBots";
import { AdvancedSwitches } from "./AdvancedSettings";
import { ArchivedBotsPanel } from "@/components/organisms/sidebar/ArchivedBotsPanel";
import { BrowserGroup } from "./BrowserSettingsRows";
import { SaveLogsRow } from "./SaveLogsRow";
import { EnginesSettings } from "@/components/organisms/engines/EnginesSettings";
import { useHiddenAis } from "@/state/server-data/ai-apps";
import { ImportSettings } from "@/components/organisms/onboarding/ImportSettings";
import { KeyboardShortcutsModal } from "@/components/organisms/app-frame/KeyboardShortcutsModal";
import { KeepAwakeGroup } from "@/components/organisms/computers/KeepAwakeGroup";
import { KeptChoicesOf } from "./KeptRows";
import { PHONE_ADVANCED_PAGE, PLACE_SERVER_PAGE } from "./settings-page-ids";
import { AddOwnServerPage } from "./AddPlaceSettings";
import { WorkspacesGroup } from "@/components/organisms/computers/WorkspacesSettings";
import { DevicePage, deviceOnPage, DevicesGroup } from "@/components/organisms/computers/DevicesSettings";
import { HomeGroup } from "@/components/organisms/computers/HomeSettings";
import { ComputersGroup } from "@/components/organisms/computers/ComputersSettings";
import { LoginsSettings } from "@/components/organisms/keys/LoginsSettings";
import { VaultContacts } from "@/components/organisms/keys/VaultContacts";
import { McpServersPanel } from "@/components/organisms/connect-apps/McpServersPanel";
import { NotificationRows } from "./NotificationSettingsRows";
import { OpenAtLoginRow } from "./OpenAtLoginRow";
import { AppMenuEntryRow } from "./AppMenuEntryRow";
import { BatteryCard } from "@/components/organisms/usage/BatteryCard";
import { ProviderSummary } from "@/components/organisms/usage/ProviderSummary";
import { UsageDisplayRow } from "@/components/organisms/usage/UsageDisplayRow";
import { UsageGraph } from "@/components/organisms/usage/UsageGraph";
import { ProfileDialog } from "./ProfileSettings";
import { SettingRow, SettingsFold, SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { Card as RowsCard, ItemRow, NavRow, NoteRow, SwitchRow, useSubPage } from "@/components/molecules/ListRows";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { personFace, ProfileFace, profileInitials } from "@/components/organisms/sidebar/person-face";
import { useServerUpdateItem } from "@/components/organisms/sidebar/use-server-update-item";
import { PointSettingsRows } from "./PointSettingsRows";
import { TalkShortcutRow } from "./TalkShortcutRow";
import { ThemeRow, useSkinChoice } from "./ThemeRow";
import { UsageSection } from "@/components/organisms/usage/UsageSection";
import { WorkspaceBackupSettings } from "./WorkspaceBackupSettings";
import { KeysPage } from "@/components/organisms/keys/KeysPage";
import { ModelDirectory } from "@/components/organisms/engines/ModelDirectory";
import { OwnServerPage } from "@/components/organisms/engines/OwnServerPage";
import { reportsUsage } from "@/lib/limit-resets";
import { useEngineLimits } from "@/state/server-data/usage-limits";
import {
  BotOrderRow, CompactIdleChatsRow, ExperimentalFeaturesRow, NeedsYouTopRow, FollowUpRow, LanguageRow, QuickUpdatesRow, SendKeyRow, TalkingStyleRow,
} from "./AppSettingsRows";

export type RemoteAccessCards = Record<"phones" | "elsewhere", ReactNode>;

function PageRow({ page, title, hint }: { page: string; title: string; hint: string }) {
  const sub = useSubPage();
  return <NavRow data-panel-page={page} title={title} hint={hint} onClick={() => sub.open(page, title)} />;
}

export function AccountRows() {
  const { state } = useStore();
  const [editing, setEditing] = useState(false);
  const profile = state.config?.profile;
  const name = profile?.name?.trim() ?? "";
  const email = profile?.email?.trim() ?? "";
  return (
    <>
      <Pressable look="row" data-settings-account="" data-settings-open="profile" onClick={() => setEditing(true)} className="flex min-w-0 items-center gap-2.5 rounded-lg">
        <ProfileFace face={personFace(profile)} initials={profileInitials(profile)} size={28} />
        <div className="min-w-0 flex-1 text-start">
          <div data-row-title="" className="truncate text-[13px] leading-[18px] text-ink">{name || t("settings.simple.account.noName")}</div>
          {email && <div data-row-hint="" className="truncate text-[12px] leading-4 text-ink-secondary">{email}</div>}
        </div>
        <span data-panel-value="" className="shrink-0 text-[13px] leading-[18px] text-ink-secondary">{t(name ? "settings.simple.account.edit" : "settings.simple.account.add")}</span>
        <ChevronRight size={14} aria-hidden="true" className="-mr-0.5 shrink-0 text-ink-tertiary rtl:-scale-x-100" />
      </Pressable>
      <KeptChoicesOf titles={[t("settings.profile.nameLabel"), t("phone.signIn.email"), t("settings.profile.forBots"), t("settings.profile.avatar.choose")]} />
      <WindowPresence>{editing && <ProfileDialog key="profile" onClose={() => setEditing(false)} />}</WindowPresence>
    </>
  );
}

export function AccentRow() {
  const bot = useColorUserBubbles();
  return (
    <SettingRow icon="palette" title={t("settings.accent.title")} subtitle={tOptional("settings.docs.accent.hint")}>
      <SegmentedControl
        value={bot ? "bot" : "neutral"}
        label={t("settings.accent.title")}
        options={[{ value: "bot", label: t("settings.accent.bot") }, { value: "neutral", label: t("settings.accent.neutral") }]}
        onValueChange={(accent) => setColorUserBubbles(accent === "bot")}
      />
    </SettingRow>
  );
}

function DressUpRow() {
  const dressed = useDressUp();
  if (resolveSkin(useSkinChoice()) !== "halloween") return null;
  return <SwitchRow title={t("settings.skin.dressUp.title")} checked={dressed} onChange={() => setDressUp(!dressed)} />;
}

export function GeneralPane() {
  const { at } = useSubPage();
  const { state } = useStore();
  const botCount = useStorePart(({ bots }) => bots?.length ?? 0);
  if (at === "import") return <AdminOnly><ImportSettings /></AdminOnly>;
  const lead = importFirst({ completedAt: state.config?.onboarding?.completedAt, lastOpenAt: previousOpenAt(), bots: botCount });
  const bring = (
    <SettingsGroup label={tPreferred("settings.docs.bring", "settings.section.import")} block="import">
      <SettingsRows><ImportRow /></SettingsRows>
    </SettingsGroup>
  );
  return (
    <>
      {lead && bring}
      <SettingsGroup label={tPreferred("settings.docs.you", "settings.group.account")} block="general">
        <SettingsRows>
          <AccountRows />
        </SettingsRows>
      </SettingsGroup>
      <SettingsGroup label={tPreferred("settings.docs.look", "settings.section.appearance")} block="appearance">
        <SettingsRows>
          <ThemeRow />
          <DressUpRow />
          <AccentRow />
          <LanguageRow />
          <BotOrderRow />
          <NeedsYouTopRow />
          <AmbientRows />
        </SettingsRows>
      </SettingsGroup>
      <SettingsGroup label={t("settings.docs.botsBehave")} block="bots-behave">
        <SettingsRows>
          <TalkingStyleRow />
          <QuickUpdatesRow />
          <CompactIdleChatsRow />
        </SettingsRows>
      </SettingsGroup>
      <SettingsGroup label={tPreferred("settings.docs.typing", "settings.simple.group.system")} block="system">
        <SettingsRows>
          <TalkShortcutRow />
          <PointSettingsRows />
          <SendKeyRow />
          <FollowUpRow />
        </SettingsRows>
      </SettingsGroup>
      <SettingsGroup label={tPreferred("settings.docs.notifications", "notifications.title")} block="notifications">
        <SettingsRows><NotificationRows /></SettingsRows>
      </SettingsGroup>
      <SettingsGroup label={t("rail.thisComputer")} block="this-computer">
        <SettingsRows>
          <OpenAtLoginRow />
          <AppMenuEntryRow />
        </SettingsRows>
      </SettingsGroup>
      {!lead && bring}
    </>
  );
}

function ImportRow() {
  const sub = useSubPage();
  return (
    <SettingRow icon="box" title={t("settings.import.rowTitle")} subtitle={t("settings.import.rowHint")}>
      <Button size="row" data-panel-page="import" onClick={() => sub.open("import", t("settings.import.rowTitle"))}>{t("settings.w6c.import.start")}</Button>
    </SettingRow>
  );
}

export function TextingPane({ remoteAccess }: { remoteAccess: RemoteAccessCards }) {
  const { at } = useSubPage();
  return <div data-settings-block={at === PHONE_ADVANCED_PAGE ? "companion-advanced" : "companion"} className="flex flex-col gap-5">{remoteAccess.phones}</div>;
}

export function ComputerPane({ remoteAccess }: { remoteAccess: RemoteAccessCards }) {
  const sub = useSubPage();
  const { at } = sub;
  const [more, setMore] = useState(false);
  if (at === PLACE_SERVER_PAGE) return <AddOwnServerPage />;
  const deviceId = deviceOnPage(at);
  if (deviceId) return <DevicePage key={deviceId} deviceId={deviceId} />;
  if (at === "elsewhere") return <div data-settings-block="remote" className="flex flex-col gap-5">{remoteAccess.elsewhere}</div>;
  return (
    <>
      <WorkspacesGroup onAdd={() => sub.open(PLACE_SERVER_PAGE, t("placeSetup.server"))} />
      <DevicesGroup />
      <HomeGroup />
      <ComputersGroup />
      <SettingsFold title={t("settings.docs.advanced")} hint={t("settings.docs.advancedHint")} open={more} onToggle={() => setMore(!more)}>
        <SettingsRows>
          <PageRow page="elsewhere" title={t("settings.simple.computer.browser")} hint={t("settings.hint.browser")} />
        </SettingsRows>
        <KeepAwakeGroup phones={phoneAppEnabled()} />
        <BrowserGroup />
      </SettingsFold>
    </>
  );
}

export function VaultPane() {
  const isAllowed = useOwnerOrAdmin() !== false;
  const lists = [useLogins(isAllowed), useSavedSecrets(isAllowed)];
  return <>
    <LoginsSettings />
    <VaultContacts isListAboveWaiting={isAllowed && lists.some(({ value, failed }) => !value && !failed)} />
  </>;
}

const versionTitle = () => `${productName()} ${appVersion()}`;

function ServerUpdatesRow() {
  const entry = useServerUpdateItem({ isOwnPage: true });
  const status = entry.phase === "idle" ? undefined : [entry.label, entry.detail].filter(Boolean).join(" ");
  const action = entry.phase === "available" ? t("settings.simple.updates.seeRelease")
    : entry.phase === "reload" ? t("settings.simple.updates.reload") : t("settings.updates.check");
  const other = showsOtherServer();
  const title = entry.check && other ? t("settings.updates.serverVersion", { version: entry.check.current })
    : other ? t("settings.updates.server") : versionTitle();
  return <UpdateRow data-settings-open="server-update" title={title} hint={status} action={action} disabled={entry.item.disabled} onClick={entry.item.onSelect} />;
}

export function WhatsNewRow() {
  const releases = useReleases(DESKTOP_AREAS);
  const [open, setOpen] = useState(false);
  const current = window.takoDesktop?.app?.version ?? appVersion();
  const own = releases?.filter((release) => release.version === current) ?? [];
  const notes = own.length ? own : (releases ?? []).slice(0, 1);
  return <>
    <NavRow data-settings-open="whats-new" title={t("whatsNew.title")} external={releases !== null && notes.length === 0}
      onClick={() => (notes.length ? setOpen(true) : void openExternalLink(RELEASES_URL))} />
    <WhatsNewDialog open={open} releases={notes} version={notes[0]?.version ?? current} onClose={() => setOpen(false)} />
  </>;
}

export function UpdatesPane() {
  return (
    <>
      <SettingsGroup label={t("settings.grok.group.version")} block="updates">
        <SettingsRows>
          <AppVersionRow fallback={<ServerUpdatesRow />} />
          <WhatsNewRow />
        </SettingsRows>
      </SettingsGroup>
      <HelpGroup />
    </>
  );
}

function HelpGroup() {
  const [about, setAbout] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  return (
    <RowsCard label={t("settings.w6.group.help")} data-settings-block="about">
      <NavRow data-settings-open="about" title={t("settings.advanced.about.about")} onClick={() => setAbout(true)} />
      <NavRow data-settings-open="shortcuts" title={t("settings.advanced.about.shortcuts")} onClick={() => setShortcuts(true)} />
      <SaveLogsRow />
      <AboutDialog open={about} onClose={() => setAbout(false)} />
      <KeyboardShortcutsModal open={shortcuts} onClose={() => setShortcuts(false)} />
    </RowsCard>
  );
}

export const advancedTitle = (page: AdvancedPage) => t(ADVANCED_PAGES.find((entry) => entry.id === page)!.labelKey);

const ADVANCED_HINTS: Record<AdvancedPage, LocaleKey> = {
  apps: "settings.hint.appsPage",
  backups: "settings.hint.backups",
};

const areSameBots = (before: readonly Bot[], after: readonly Bot[]) => before.length === after.length && before.every((bot, at) => bot === after[at]);

export function AdvancedIndex({ onOpen }: { onOpen: (page: AdvancedPage) => void }) {
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [archivedDone, setArchivedDone] = useState("");
  const archived = useStorePart(({ bots }) => bots.filter((bot) => bot.hidden && !bot.movedTo), areSameBots);
  return (
    <>
      <AdvancedSwitches />
      <RowsCard label={t("settings.docs.everythingElse")} data-settings-block="advanced-pages">
        {ADVANCED_PAGES.map((page) => (
          <NavRow key={page.id} data-settings-advanced={page.id} title={advancedTitle(page.id)} hint={t(ADVANCED_HINTS[page.id])} onClick={() => onOpen(page.id)} />
        ))}
        {archived.length > 0 && <NavRow data-settings-open="archived" title={t("settings.advanced.bots.archived")} hint={t("settings.hint.archived")} value={archived.length} onClick={() => { setArchivedDone(""); setArchivedOpen(true); }} />}
        {archivedDone && <NoteRow><span role="status">{archivedDone}</span></NoteRow>}
      </RowsCard>
      <WindowPresence>{archivedOpen && <ArchivedBotsPanel key="archived" bots={archived} onClose={() => setArchivedOpen(false)} onDone={setArchivedDone} />}</WindowPresence>
    </>
  );
}

function AppsPage() {
  const { dispatch } = useStore();
  const { at } = useSubPage();
  if (at === "mcp") return <div data-settings-block="mcp" className="contents"><AdminOnly><McpServersPanel /></AdminOnly></div>;
  return (
    <>
      <RowsCard label={tPreferred("settings.docs.appsTools", "settings.w6.apps.title")} data-settings-block="apps">
        <NavRow data-settings-open="apps" title={t("settings.advanced.apps.connected.title")} hint={t("settings.hint.apps")} onClick={() => dispatch({ type: "togglePlugins", open: true, surface: "apps" })} />
        <PageRow page="mcp" title={t("settings.advanced.apps.mcp")} hint={t("settings.hint.mcp")} />
      </RowsCard>
      <SettingsGroup label={t("settings.apps.learning")} block="builder">
        <div data-settings-block="experimental" className="contents">
          <ExperimentalFeaturesRow />
        </div>
      </SettingsGroup>
    </>
  );
}

export function UsagePane() {
  const { at } = useSubPage();
  const limits = useEngineLimits().filter(reportsUsage);
  const showsFigures = limits.length > 0;
  if (at === "breakdown") {
    return <AdminOnly note="settings.adminOnly.usage"><UsageSection /></AdminOnly>;
  }
  return (
    <>
      <ProviderSummary limits={limits} />
      <AdminOnly note="settings.adminOnly.usage"><BatteryCard /><UsageGraph /></AdminOnly>
      <RowsCard label={t("settings.docs.usageMore")} data-settings-block={showsFigures ? undefined : "usage"}>
        {showsFigures ? <UsageDisplayRow /> : <ItemRow title={t("settings.usage.empty.title")} hint={t("settings.s2.usage.emptyHint")} />}
        <PageRow page="breakdown" title={t("settings.usage.breakdown")} hint={t("settings.hint.breakdown")} />
      </RowsCard>
    </>
  );
}

function BackupsPage() {
  return <div data-settings-block="backups" className="flex flex-col gap-5"><AdminOnly><WorkspaceBackupSettings /></AdminOnly></div>;
}

export function ModelsPane() {
  const { at } = useSubPage();
  const mayChange = useOwnerOrAdmin() !== false;
  const { value: hidden, failed } = useHiddenAis(mayChange);
  const isListAboveWaiting = mayChange && !hidden && !failed;
  if (at === "keys") return <div data-settings-block="connections" className="contents"><AdminOnly><KeysPage /></AdminOnly></div>;
  if (at === "companies") return <div data-settings-block="companies" className="contents"><AdminOnly><ModelDirectory ownServers={false} /></AdminOnly></div>;
  if (at === "own-server") return <div data-settings-block="ownServer" className="contents"><AdminOnly><OwnServerPage /></AdminOnly></div>;
  const engines = <div data-settings-block="engines" className="contents"><AdminOnly><EnginesSettings /></AdminOnly></div>;
  if (at || isListAboveWaiting) return engines;
  return (
    <>
      {engines}
      <RowsCard data-settings-block="more-models">
        <PageRow page="companies" title={t("models.directory.title")} hint={t("models.directory.hint")} />
        <PageRow page="own-server" title={t("settings.simple.ai.custom")} hint={t("settings.simple.ai.custom.hint")} />
      </RowsCard>
      <RowsCard label={t("settings.rows.more")} data-settings-block="models-more">
        <PageRow page="keys" title={t("settings.section.connections")} hint={t("settings.hint.keys")} />
      </RowsCard>
      <BotDefaultsRows />
    </>
  );
}

export function AdvancedPageView({ page }: { page: AdvancedPage }) {
  switch (page) {
    case "apps": return <AppsPage />;
    case "backups": return <BackupsPage />;
  }
}
