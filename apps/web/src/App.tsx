import { useNoteConnectedAis } from "@/lib/ai-connected-before";
import { useOwnerRecord } from "@/lib/owner-record";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { ChevronLeft, Menu } from "./icons";
import { WindowPresence, WindowStylesAtStart } from "@/components/molecules/Window";
import { useKeptValuesAhead } from "@/state/server-data/kept-values";
import { useOpenWaitsAhead } from "@/state/server-data/open-waits";
import { openBot, StoreProvider, useStore, type Bot } from "@/state/store";

import { nextShortcutBot, shortcutBots, shortcutTargets, shownBotIds } from "@/lib/sidebar-shortcut-order";
import { useWelcomeIncoming, useWelcomeViewer, WelcomeGate, welcomeSettledHere } from "@/components/organisms/onboarding/WelcomeGate";
import { IslandIntroHost } from "@/components/organisms/onboarding/IslandIntroHost";
import { useWarmChatImages } from "@/components/organisms/attachments/use-warm-chat-images";
import { useBehindWelcome, type WelcomeViewer } from "@/lib/onboarding";
import { LiveCallHost } from "@/components/organisms/voice/LiveCallHost";
import { AmbientPublisher } from "@/ambient/AmbientPublisher";
import { MacEmptyMain, useMacEmptyPrompt } from "@/components/organisms/onboarding/MacEmptyMain";
import { PlaceSetupHost } from "@/components/organisms/computers/PlaceSetupHost";
import { useMacEmpty } from "@/lib/bots-elsewhere";
import { openPlaceSetup } from "@/lib/place-setup";
import { ThreadRefsProvider } from "@/components/organisms/chat/ThreadRefs";
import { parseComputerHelp } from "@/lib/computer-control";
import { FrameMeter } from "@/components/organisms/app-frame/FrameMeter";
import { Sidebar } from "@/components/organisms/sidebar/Sidebar";
import { ChatView } from "@/components/organisms/chat/ChatView";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { useEdgeSwipeOpen } from "@/components/organisms/sidebar/SidebarDrawer";
import { usePhoneViewport } from "@/lib/phone-viewport";
import { ConnectAppsHost, connectAppsPageFor, openConnectApps } from "@/components/organisms/connect-apps";
import { KeyboardShortcutsModal, preloadScreens, SettingsModal } from "@/components/organisms/app-frame/desktop-screens";
import { WorkspaceBackupRecovery } from "@/components/organisms/settings/WorkspaceBackupRecovery";
import { AppNotices } from "@/components/organisms/app-frame/AppNotices";
import { FailedAnswerToast } from "@/components/organisms/message-cards/FailedAnswerToast";
import { ConfigFileStrip } from "@/components/organisms/app-frame/ConfigFileStrip";
import { useInboxLoader } from "@/state/inbox";
import { needsYouVersion } from "@/lib/needs-you-version";
import { DesktopCapabilitiesProvider, roomForWindowButtons, useCaptionChrome, useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import { WindowCaptionButtons } from "@/components/organisms/app-frame/WindowCaptionButtons";
import { NoEngines } from "@/components/organisms/onboarding/NoEngines";
import { useEndClosedScreens } from "@/components/organisms/computers/use-end-closed-screens";
import { ComputerLingerHost } from "@/components/organisms/computers/computer-linger";
import { CommandPalette } from "@/components/organisms/app-frame/CommandPalette";
import { CreateBotDialog, openCreateBot } from "@/components/organisms/sidebar/CreateBotDialog";
import { NewDeviceThreadDialog } from "@/components/organisms/computers/DeviceMenu";
import { SideColumn } from "@/components/organisms/right-side/SideColumn";
import { RightSide } from "@/components/organisms/right-side/RightSide";
import { useSideCover } from "@/components/organisms/right-side/use-side-cover";
import { useSideFit } from "@/components/organisms/right-side/use-side-fit";
import { useSideKeys } from "@/components/organisms/right-side/use-side-keys";
import { glideColumns } from "@/components/organisms/app-frame/column-glide";
import { minWidthBesideSidebar } from "@/lib/column-widths";
import { readLastConversation } from "@/lib/last-conversation";
import { setSidebarHasRoom } from "@/lib/sidebar-preferences";
import { frontTab } from "@/state/right-side";
import { TitleTooltips } from "@/components/molecules/TitleTooltips";
import { botCycleStep, shouldOpenKeyboardShortcuts } from "@/lib/keyboard-shortcuts";
import { effectiveLanguage, useLanguageChoice, usePageLanguage } from "@/lib/language-preference";
import { botShowsUnread, showBrowserUnread } from "@/lib/bot-unread";
import { phonePairingSettingsAction, takePhonePairingRequest } from "@/lib/phone-pairing"; import { phoneAppEnabled } from "@/lib/feature-flags";
import { useDesktopNotificationOpens, useExternalChatLinks } from "@/hooks/use-external-chat-links"; import { useNotesFromDownloads, useNotesReminder } from "@/components/organisms/composer/NotesWaiting";import { useReadShownChatOnFocus } from "@/hooks/use-read-shown-chat";
import { usePresence } from "@/hooks/use-presence";
import { startDesktopPresence } from "@/lib/desktop-presence";
import { AppEmptyMain } from "@/components/organisms/app-frame/AppEmptyMain";
import { BootCover } from "@/components/organisms/app-frame/BootCover";
import { activeLocale, t } from "@/lib/i18n";
import { BOOT_COVER_GRACE_MS, loadingLine, useElapsed, useLoadGaveUp, useWakingLine } from "@/lib/app-loading";
import { SESSION_ENDED_REASON, useSessionEnded } from "@/lib/session-ended";
import { forgetMarkedPictures } from "@/lib/unsent-marks";
import { PairPage } from "./pair/PairPage";
import { useDesktopOutbox } from "./state/desktop-outbox";
import { lazyScreen } from "@/components/organisms/app-frame/lazy-screen";

const BotsElsewhere = lazyScreen("BotsElsewhere", async () => (await import("@/components/organisms/onboarding/BotsElsewhere")).BotsElsewhere);

type InLanguage = { locale: string };

const Strips = memo(function Strips({ quiet, viewer }: InLanguage & { quiet: boolean; viewer: WelcomeViewer | null }) {
  return <><ConfigFileStrip /><AppNotices quiet={quiet} viewer={viewer} /></>;
});

const SidebarColumn = memo(function SidebarColumn({ beside, open, onClose }: InLanguage & ComponentProps<typeof Sidebar>) {
  return <Sidebar beside={beside} open={open} onClose={onClose} />;
});

const OpenChat = memo(function OpenChat({ bot }: InLanguage & { bot: Bot }) {
  return <OnBotDevice of={bot}><ChatView bot={bot} /></OnBotDevice>;
});

const SideTabs = memo(function SideTabs({ bot, loading, chatId }: InLanguage & ComponentProps<typeof RightSide>) {
  return <RightSide bot={bot} loading={loading} chatId={chatId} />;
});

const Settings = memo<InLanguage>(function Settings() {
  return <SettingsModal />;
});

const Hosts = memo<InLanguage>(function Hosts() {
  return <><FailedAnswerToast /><ConnectAppsHost /><PlaceSetupHost /><ComputerLingerHost /></>;
});

const DialogsAboveModals = memo(function DialogsAboveModals({ onPaletteOpen }: InLanguage & { onPaletteOpen: (open: boolean) => void }) {
  return <><CreateBotDialog /><NewDeviceThreadDialog /><CommandPalette onOpenChange={onPaletteOpen} /><TitleTooltips /><WindowStylesAtStart /></>;
});

const CaptionButtons = memo<InLanguage>(function CaptionButtons() {
  return <WindowCaptionButtons />;
});

function Shell({ viewer }: { viewer: WelcomeViewer | null }) {
  const { state, dispatch } = useStore();
  useEffect(() => forgetMarkedPictures, []);
  useDesktopOutbox();
  useInboxLoader(needsYouVersion(state.bots, state.notifications));
  useWarmChatImages(state.bots);
  useOpenWaitsAhead();
  useKeptValuesAhead();
  const { capabilities } = useDesktopCapabilities();
  const captionChrome = useCaptionChrome();
  const unreadCount = state.bots.filter((bot) => !bot.hidden && botShowsUnread(bot)).length;
  useEffect(() => {
    if (!window.takoDesktop?.environments) return;
    const openSharingSettings = () => dispatch({ type: "toggleAppSettings", open: true, section: "desktopWorkspaces" });
    const shareComputerOrConnectServer = (computerId?: string | null) => (computerId ? openSharingSettings() : openPlaceSetup("server"));
    const url = new URL(window.location.href);
    const requestedSettings = url.searchParams.get("desktop-settings");
    if (requestedSettings === "workspaces") {
      url.searchParams.delete("desktop-settings");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      if (url.searchParams.has("share-computer")) openSharingSettings();
      else openPlaceSetup();
    }
    return window.takoDesktop.environments.onOpenSettings?.(shareComputerOrConnectServer);
  }, [dispatch]);
  useEffect(() => {
    const rest = takePhonePairingRequest(window.location.href);
    if (rest === null) return;
    window.history.replaceState(null, "", rest);
    if (phoneAppEnabled()) dispatch(phonePairingSettingsAction());
  }, [dispatch]);
  useEffect(() => {
    if (!state.pluginsOpen) return;
    openConnectApps(connectAppsPageFor(state.pluginsSurface));
    dispatch({ type: "togglePlugins", open: false });
  }, [state.pluginsOpen, state.pluginsSurface, dispatch]);
  useExternalChatLinks(state, dispatch); useDesktopNotificationOpens(state, dispatch);
  useNotesReminder();
  useNotesFromDownloads();
  usePresence(state);
  useEffect(() => startDesktopPresence(), []);
  const [drawerOpen, setDrawerOpen] = useState(false);
  usePageLanguage(effectiveLanguage(useLanguageChoice(), state.config?.language));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const unreachable = useLoadGaveUp(state.loadFailed === true);
  const wakingLine = useWakingLine(state.loadWaking === true);
  useNoteConnectedAis(state.instances);
  const loading = loadingLine({ connected: state.connected, hydrated: state.hydrated === true, developer: import.meta.env.DEV, unreachable });
  const bot = state.bots.find((b) => b.id === state.selectedId) ?? state.bots.find((b) => !b.hidden);
  useOwnerRecord(bot);
  const macFrom = useMacEmpty();
  const [macPrompt, dismissMacPrompt] = useMacEmptyPrompt(macFrom);
  const chatId = bot?.id ?? readLastConversation() ?? "";
  const { side, shown: sideFits, sidebarHasRoom } = useSideFit(chatId);
  const front = frontTab(side, chatId);
  const loadingBot = !bot && state.hydrated !== true;
  const sideOpen = sideFits && (Boolean(bot) || loadingBot || (front !== undefined && front.kind !== "bot"));
  const sideCovers = useSideCover({ side, chatId, open: sideOpen });
  useSideKeys({ chatId, hasBot: Boolean(bot), shown: sideOpen });
  useEndClosedScreens(side.appTabs);
  useLayoutEffect(() => {
    queueMicrotask(() => glideColumns(() => setSidebarHasRoom(sidebarHasRoom), { turnsSidebar: true }));
  }, [sidebarHasRoom]);
  const phoneLayout = useMediaQuery(PHONE_LAYOUT, false);
  useEdgeSwipeOpen(phoneLayout && !drawerOpen, () => setDrawerOpen(true));
  usePhoneViewport(phoneLayout);

  const noEngines =
    state.connected &&
    state.instances.length > 0 &&
    !state.instances.some((i) => i.snapshot.state === "available");
  const welcomeIncoming = useWelcomeIncoming(viewer);
  const [isPastWelcome] = useState(welcomeSettledHere);
  const coverGraceOver = useElapsed(BOOT_COVER_GRACE_MS);
  const behindWelcome = useBehindWelcome();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || state.shortcutsOpen) return;
      if (shouldOpenKeyboardShortcuts(e)) {
        e.preventDefault();
        dispatch({ type: "toggleShortcuts", open: true });
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const bots = shortcutBots(state.bots.filter((b) => !b.hidden), shownBotIds(document.querySelector("[data-sidebar-root]")));
      const step = e.shiftKey ? botCycleStep(e) : null;
      if (e.key === "n" && !e.shiftKey) {
        e.preventDefault();
        openCreateBot();
      } else if (/^[1-9]$/.test(e.key)) {
        const target = shortcutTargets(state.bots.filter((b) => !b.hidden), shownBotIds(document.querySelector("[data-sidebar-root]")))[Number(e.key) - 1];
        if (target) {
          e.preventDefault();
          openBot(dispatch, target);
        }
      } else if (step !== null) {
        const next = nextShortcutBot(bots, state.selectedId, step);
        if (next) {
          e.preventDefault();
          openBot(dispatch, next);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.bots, state.selectedId, state.shortcutsOpen, dispatch]);

  useReadShownChatOnFocus();
  useEffect(() => {
    if (window.takoDesktop?.setUnreadCount) window.takoDesktop.setUnreadCount(unreadCount);
    else showBrowserUnread(unreadCount);
  }, [unreadCount]);

  useEffect(() => preloadScreens(location.hostname, import.meta.env.DEV), []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [state.selectedId, bot?.threadId, state.activeView, state.pluginsOpen, state.settingsOpen]);

  useEffect(() => {
    return window.takoDesktop?.onOpenAppSettings?.(() => {
      dispatch({ type: "toggleAppSettings", open: true });
    });
  }, [dispatch]);

  useEffect(() => {
    return window.takoDesktop?.desktopViewer?.onState((viewer) => {
      if (viewer.open || !viewer.contextId) return;
      const botId = viewer.contextId;
      void fetch(`/api/bots/${botId}/computer/control`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "release" }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((snap) => {
          if (snap) dispatch({ type: "computerControl", botId, held: snap.held === true, helpReason: snap.helpReason ?? null, help: parseComputerHelp(snap.help) });
        })
        .catch(() => {});
      void fetch(`/api/bots/${botId}/computer/viewer-close`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).catch(() => {});
    });
  }, [dispatch]);

  useLayoutEffect(() => {
    for (const [name, room] of Object.entries(roomForWindowButtons(capabilities.windowChrome))) document.documentElement.style.setProperty(name, room);
  }, [capabilities.windowChrome]);

  const locale = activeLocale();
  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    menuButtonRef.current?.focus();
  }, []);
  return (
    <div className="flex h-full flex-col">
      <div data-notices-behind-welcome className="contents" {...behindWelcome}><Strips locale={locale} quiet={paletteOpen || drawerOpen} viewer={viewer} /></div>
      <div className="relative flex min-h-0 flex-1">
      <button
        type="button"
        ref={menuButtonRef} {...behindWelcome}
        aria-label={t("app.openBotList")}
        aria-expanded={drawerOpen}
        onClick={() => setDrawerOpen(true)}
        className="absolute left-3 top-3 z-30 max-md:left-[var(--narrow-button-x,0.75rem)] rounded-md p-1.5 text-ink-secondary hover:bg-raised hover:text-ink max-md:top-2.5 max-md:flex max-md:size-10 max-md:items-center max-md:justify-center max-md:rounded-full max-md:border max-md:border-transparent max-md:bg-card max-md:p-0 max-md:text-ink md:hidden"
      >
        <Menu size={18} className="max-md:hidden" />
        <ChevronLeft size={20} aria-hidden="true" className="hidden max-md:block" />
      </button>
      <div data-app-behind-welcome className="contents" {...behindWelcome}>
      <SidebarColumn locale={locale} beside={minWidthBesideSidebar(sideOpen)} open={drawerOpen} onClose={closeDrawer} />
      <div data-canvas-stage className="relative flex min-w-0 flex-1">
        <div className="contents" inert={sideCovers} style={sideOpen ? { "--caption-room": "0px", "--divider-room": "6px" } as CSSProperties : undefined}>
        {noEngines ? (
          <NoEngines />
        ) : bot ? (
          <OpenChat locale={locale} bot={bot} />
        ) : (
          <AppEmptyMain loading={loading} notice={state.notice} say={wakingLine && t(wakingLine)} />
        )}
        </div>
        <SideColumn glidesWithin={chatId} open={sideOpen} width={state.sideWidth} coversChat={sideCovers}>
          <SideTabs locale={locale} bot={bot} loading={loadingBot} chatId={chatId} />
        </SideColumn>
      </div>
      <WindowPresence>{macPrompt && macFrom && !noEngines && <MacEmptyMain key="mac-empty-main" from={macFrom} onClose={dismissMacPrompt} />}</WindowPresence>
      </div>
      <WindowPresence>{state.appSettingsOpen && <Settings key="settings" locale={locale} />}</WindowPresence>
      <BootCover busy={loading.busy && !bot && !noEngines && !(isPastWelcome && coverGraceOver)} hold={welcomeIncoming} say={wakingLine && t(wakingLine)} />
      <Hosts locale={locale} />
      <WindowPresence>
        {state.shortcutsOpen && (
          <KeyboardShortcutsModal
            key="shortcuts"
            open
            onClose={() => dispatch({ type: "toggleShortcuts", open: false })}
          />
        )}
      </WindowPresence>
      <DialogsAboveModals locale={locale} onPaletteOpen={setPaletteOpen} />
      {/* Blink resolves -webkit-app-region in DOM order, so this no-drag twin after the headers cuts the drawer button back out. */}
      <span
        aria-hidden
        data-drawer-button-no-drag
        style={captionChrome.noDragStyle}
        className="pointer-events-none absolute left-3 top-3 size-[30px] md:hidden"
      />
      </div>
      {/* Last child on purpose: Blink resolves -webkit-app-region in DOM order, so no-drag buttons must follow every drag region. */}
      <CaptionButtons locale={locale} />
    </div>
  );
}

function Application({ probes }: { probes?: ReactNode }) {
  const viewer = useWelcomeViewer();
  return (
    <DesktopCapabilitiesProvider>
      <StoreProvider>
        <ThreadRefsProvider>
          <Shell viewer={viewer} />
          <FrameMeter />
        </ThreadRefsProvider>
        <WelcomeGate viewer={viewer} />
        <BotsElsewhere />
        <IslandIntroHost />
        <LiveCallHost />
        <AmbientPublisher />
        {probes}
      </StoreProvider>
    </DesktopCapabilitiesProvider>
  );
}

export default function App({ children: probes }: { children?: ReactNode } = {}) {
  const ended = useSessionEnded();
  if (ended) return <PairPage initialCode={null} reason={SESSION_ENDED_REASON} />;
  return <WorkspaceBackupRecovery><Application probes={probes} /></WorkspaceBackupRecovery>;
}
