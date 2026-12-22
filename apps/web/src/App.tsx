import { useNoteConnectedAis } from "@/lib/ai-connected-before";
import { useOwnerRecord } from "@/lib/owner-record";
import { FromOwner } from "@/components/FromOwner";
import { OnBotDevice } from "@/components/OnBotDevice";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, Menu } from "./icons";
import { AnimatePresence } from "motion/react";
import { openBot, StoreProvider, useStore } from "@/state/store";

import { nextShortcutBot, shortcutBots, shortcutTargets, shownBotIds, shownRowIds } from "@/lib/sidebar-shortcut-order";
import { useWelcomeIncoming, useWelcomeViewer, WelcomeGate, welcomeSettledHere } from "@/components/onboarding/WelcomeGate";
import { IslandIntroHost } from "@/components/onboarding/IslandIntroHost";
import { CloudTimeZoneSync } from "@/components/CloudTimeZone";
import { useWarmChatImages } from "@/components/use-warm-chat-images";
import { useBehindWelcome, type WelcomeViewer } from "@/lib/onboarding";
import { LiveCallHost } from "@/components/LiveCallHost";
import { liveCallEnabled } from "@/lib/feature-flags";
import { AmbientPublisher } from "@/ambient/AmbientPublisher";
import { MacEmptyMain, useMacEmptyPrompt } from "@/components/MacEmptyMain";
import { PlaceSetupHost } from "@/components/PlaceSetupHost";
import { useMacEmpty } from "@/lib/bots-elsewhere";
import { openPlaceSetup } from "@/lib/place-setup";
import { ThreadRefsProvider } from "@/components/ThreadRefs";
import { parseComputerHelp } from "@/lib/computer-control";
import { Sidebar } from "@/components/Sidebar";
import { ChatView } from "@/components/ChatView";
import { GroupView } from "@/components/GroupView";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { useEdgeSwipeOpen } from "@/components/SidebarDrawer";
import { usePhoneViewport } from "@/lib/phone-viewport";
import { preloadConnectedApps } from "@/lib/connected-apps";
import { ConnectAppsHost, connectAppsPageFor, openConnectApps } from "@/components/connect-apps";
import {
  BotSettingsDialog, InboxPanel, KeyboardShortcutsModal,
  preloadScreens, RemoteAgentSettingsPanel, RoomPanel, SettingsModal,
} from "@/components/lazy-screens";
import { useRoomPanelShown } from "@/lib/room-panel";
import { WorkspaceBackupRecovery } from "@/components/WorkspaceBackupSettings";
import { AppNotices } from "@/components/AppNotices";
import { FailedAnswerToast } from "@/components/FailedAnswerToast";
import { EgressFallbackNotice } from "@/components/EgressFallbackNotice";
import { LiveConnectionStrip } from "@/components/LiveConnectionStrip";
import { ConfigFileStrip } from "@/components/ConfigFileStrip";
import { HomeLine } from "@/components/HomeLine";
import { useTeamChats } from "@/state/team-chats";
import { needsYouVersion, useTeamPeopleLoader } from "@/state/team-people";
import { inboxVersion, useInboxLoader, useInboxPanel, useInboxReady, useInboxSupport } from "@/state/inbox";
import { DesktopCapabilitiesProvider, useCaptionChrome, narrowPastLights, useDesktopCapabilities, windowFramed } from "@/components/DesktopCapabilities";
import { WindowCaptionButtons } from "@/components/WindowCaptionButtons";
import { WindowFrameBar } from "@/components/WindowFrameBar";
import { cn } from "@/lib/cn";
import { NoEngines } from "@/components/NoEngines";
import { ComputerLingerHost } from "@/components/bot-panel/computer-linger";
import { CommandPalette } from "@/components/CommandPalette";
import { CreateBotDialog, openCreateBot } from "@/components/CreateBotDialog";
import { NewDeviceThreadDialog } from "@/components/DeviceMenu";
import { PANEL_DOCKS_AT, SideColumn } from "@/components/SideColumn";
import { CanvasStage } from "@/components/designs/CanvasStage";
import { closeCanvas, useOpenCanvas } from "@/components/designs/open-canvas";
import { usePanelLink } from "@/components/bot-panel/panel-link";
import { PanelPlaceholder } from "@/components/bot-panel/PanelPlaceholder";
import { TitleTooltips } from "@/components/TitleTooltips";
import { botCycleStep, shouldOpenKeyboardShortcuts } from "@/lib/keyboard-shortcuts";
import { effectiveLanguage, useLanguageChoice, usePageLanguage } from "@/lib/language-preference";
import { botUnreadCount, showBrowserUnread } from "@/lib/bot-unread";
import { phonePairingSettingsAction, takePhonePairingRequest } from "@/lib/phone-pairing"; import { phoneAppEnabled } from "@/lib/feature-flags"; import { takeConnectRequest } from "@/lib/connect-link";
import { useDesktopNotificationOpens, useExternalChatLinks } from "@/hooks/use-external-chat-links"; import { useNotesFromDownloads, useNotesReminder } from "@/components/NotesWaiting";import { useReadShownChatOnFocus } from "@/hooks/use-read-shown-chat";
import { usePresence } from "@/hooks/use-presence";
import { startDesktopPresence } from "@/lib/desktop-presence";
import { useComputerPanelActivity } from "@/hooks/use-computer-panel-activity";
import { useBrowserPanelReveal } from "@/hooks/use-browser-panel-reveal";
import { AppEmptyMain } from "@/components/AppEmptyMain";
import { BootCover } from "@/components/BootCover";
import { t } from "@/lib/i18n";
import { BOOT_COVER_GRACE_MS, loadingLine, useElapsed, useLoadGaveUp, useWakingLine } from "@/lib/app-loading";
import { useAiSwitchKeeper } from "@/lib/ai-switch";
import { SESSION_ENDED_REASON, useSessionEnded } from "@/lib/session-ended";
import { PairPage } from "./pair/PairPage";
import { useDesktopOutbox } from "./state/desktop-outbox";
import { lazyScreen } from "@/components/lazy-screen";

const BotsElsewhere = lazyScreen("BotsElsewhere", async () => (await import("@/components/BotsElsewhere")).BotsElsewhere);

function Shell({ viewer }: { viewer: WelcomeViewer | null }) {
  const { state, dispatch } = useStore();
  useDesktopOutbox();
  useTeamChats(state.config);
  const needsYou = needsYouVersion(state.bots, state.groups, state.notifications);
  useTeamPeopleLoader(state.config, needsYou);
  useInboxLoader(`${inboxVersion(state.bots) ?? ""}|${needsYou}`);
  const inboxReady = useInboxReady();
  const inboxSupported = useInboxSupport() !== "no";
  const inbox = useInboxPanel();
  const inboxShown = inbox.open && (inboxReady || inboxSupported);
  // A Switch AI pick lands once its stopped turn's chat is idle, wherever the person is by then.
  useAiSwitchKeeper({ bots: state.bots, dispatch });
  useWarmChatImages(state.bots);
  const { capabilities } = useDesktopCapabilities();
  const captionChrome = useCaptionChrome();
  const unreadCount =
    state.bots.filter((bot) => !bot.hidden).reduce((sum, bot) => sum + botUnreadCount(bot), 0) +
    state.groups.filter((group) => group.unread).length;
  const remoteClient = window.duskDesktop?.remoteClient?.active === true;
  // the bot's panel docks beside the sidebar only while the chat keeps its minimum width beside it
  const botPanelDocks = useMediaQuery(`(min-width: ${PANEL_DOCKS_AT}px)`, true);
  useEffect(() => {
    if (!window.duskDesktop?.environments) return;
    const open = () => dispatch({ type: "toggleAppSettings", open: true, section: "desktopWorkspaces" });
    // connect a server (the switcher, the rail's ＋): the guided setup at its ways to connect, never Settings; sharing this computer
    // with one still lands on its Settings page
    const connect = (computerId?: string | null) => (computerId ? open() : openPlaceSetup("server"));
    const url = new URL(window.location.href);
    const requestedSettings = url.searchParams.get("desktop-settings");
    if (requestedSettings === "workspaces") {
      url.searchParams.delete("desktop-settings");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      if (url.searchParams.has("share-computer")) open();
      else openPlaceSetup();
    }
    return window.duskDesktop.environments.onOpenSettings?.(connect);
  }, [dispatch]);
  useEffect(() => {
    const rest = takePhonePairingRequest(window.location.href);
    if (rest === null) return;
    window.history.replaceState(null, "", rest);
    if (phoneAppEnabled()) dispatch(phonePairingSettingsAction());
  }, [dispatch]);
  useEffect(() => { // A bot's link to a connection that needs the person on My Cloud opens the page that connects it.
    const request = takeConnectRequest(window.location.href);
    if (!request) return;
    window.history.replaceState(null, "", request.rest);
    dispatch("section" in request ? { type: "toggleAppSettings", open: true, section: request.section } : { type: "togglePlugins", open: true, surface: request.surface });
  }, [dispatch]);
  useEffect(() => { // every way into the old Plugins screen opens Connect Apps
    if (!state.pluginsOpen) return;
    openConnectApps(connectAppsPageFor(state.pluginsSurface));
    dispatch({ type: "togglePlugins", open: false });
  }, [state.pluginsOpen, state.pluginsSurface, dispatch]);
  useExternalChatLinks(state, dispatch); useDesktopNotificationOpens(state, dispatch);
  useNotesReminder();
  useNotesFromDownloads();
  usePresence(state, dispatch);
  useEffect(() => startDesktopPresence(), []);
  const [drawerOpen, setDrawerOpen] = useState(false);
  usePageLanguage(effectiveLanguage(useLanguageChoice(), state.config?.language));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const unreachable = useLoadGaveUp(state.loadFailed === true);
  const wakingLine = useWakingLine(state.loadWaking === true);
  useNoteConnectedAis(state.instances);
  const loading = loadingLine({ connected: state.connected, hydrated: state.hydrated === true, developer: import.meta.env.DEV, unreachable });
  const group = state.groups.find((g) => g.id === state.selectedId);
  const bot = group ? undefined : (state.bots.find((b) => b.id === state.selectedId) ?? state.bots.find((b) => !b.hidden));
  useOwnerRecord("bot", bot);
  const macFrom = useMacEmpty();
  const [macPrompt, dismissMacPrompt] = useMacEmptyPrompt(macFrom);
  const canvasOpen = useOpenCanvas()?.phase === "open";
  const panelMayShow = state.activeView === "chat" && !canvasOpen;
  useBrowserPanelReveal({ bot, active: panelMayShow, panel: state.settingsOpen ? state.botSettingsSection ?? null : null, dispatch });
  useComputerPanelActivity({ bot, active: panelMayShow, settingsOpen: state.settingsOpen, targetKey: `${bot?.vpsAlias}:${bot?.section}:${state.config?.vps?.sshAlias}:${state.config?.vps?.mode}:${state.config?.vps?.independentScreens}`, dispatch });
  const roomPanelOpen = useRoomPanelShown({ group, state, simple: !remoteClient });
  const panelLink = usePanelLink();
  useEffect(() => {
    if (state.settingsOpen || roomPanelOpen || inboxShown) queueMicrotask(closeCanvas);
  }, [state.settingsOpen, roomPanelOpen, inboxShown, inbox, panelLink]);
  const phoneLayout = useMediaQuery(PHONE_LAYOUT, false);
  useEdgeSwipeOpen(phoneLayout && !drawerOpen, () => setDrawerOpen(true));
  usePhoneViewport(phoneLayout);

  const noEngines =
    state.connected &&
    state.instances.length > 0 &&
    !state.instances.some((i) => i.snapshot.state === "available");
  const welcomeIncoming = useWelcomeIncoming(viewer);
  // a device past its welcome sees its app after a moment, waking, rather than the cover until every bot answers
  const [returning] = useState(welcomeSettledHere);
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
        const target = shortcutTargets(state.bots.filter((b) => !b.hidden), state.groups, shownRowIds(document.querySelector("[data-sidebar-root]")))[Number(e.key) - 1];
        if (target) {
          e.preventDefault();
          if (target.kind === "bot") openBot(dispatch, target.bot);
          else dispatch({ type: "select", id: target.group.id });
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
  }, [state.bots, state.groups, state.selectedId, state.shortcutsOpen, dispatch]);

  useReadShownChatOnFocus();
  // Grok Bot widens its window for the panel rather than squeezing the chat; a browser tab can't, so there it overlays.
  const settingsOpened = useRef(state.settingsOpen);
  useEffect(() => {
    const opened = state.settingsOpen && !settingsOpened.current;
    settingsOpened.current = state.settingsOpen;
    const grow = PANEL_DOCKS_AT - window.innerWidth;
    if (opened && grow > 0) void window.duskDesktop?.windowControls?.resizeWidthBy?.(grow).catch(() => {});
  }, [state.settingsOpen]);
  useEffect(() => {
    if (window.duskDesktop?.setUnreadCount) window.duskDesktop.setUnreadCount(unreadCount);
    else showBrowserUnread(unreadCount);
  }, [unreadCount]);

  useEffect(() => {
    if (!state.connected) return;
    void preloadConnectedApps(false, true).catch(() => {});
  }, [state.connected]);

  useEffect(() => preloadScreens(location.hostname, import.meta.env.DEV), []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [state.selectedId, bot?.threadId, group?.threadId, state.activeView, state.pluginsOpen, state.settingsOpen]);

  useEffect(() => {
    return window.duskDesktop?.onOpenAppSettings?.(() => {
      dispatch({ type: "toggleAppSettings", open: true });
    });
  }, [dispatch]);

  useEffect(() => {
    return window.duskDesktop?.desktopViewer?.onState((viewer) => {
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

  const settingsOverlay = !botPanelDocks;
  const overlayBot = state.settingsOpen && bot && !remoteClient && settingsOverlay ? bot : null;
  const overlayBefore = useRef(false);
  const overlaySlidesIn = !overlayBefore.current;
  useEffect(() => { overlayBefore.current = overlayBot !== null; });
  // a reload with the panel open keeps its column from the first frame, not only once the bots arrive
  const panelLoading = state.settingsOpen && !bot && !group && state.hydrated !== true && !remoteClient && !settingsOverlay;
  const sidePanelOpen = Boolean(state.settingsOpen && bot && !remoteClient && !settingsOverlay) || Boolean(roomPanelOpen && group) || panelLoading;
  const framed = windowFramed(capabilities);
  const pastLights = narrowPastLights(capabilities);
  const strips = <>
    <LiveConnectionStrip connected={state.connected} hydrated={state.hydrated === true} />
    <ConfigFileStrip />
    <HomeLine />
    <AppNotices quiet={paletteOpen || drawerOpen} viewer={viewer} />
    <EgressFallbackNotice />
  </>;
  return (
    <div className={cn("flex h-full flex-col", framed && "bg-frame")} style={pastLights}>
      <WindowFrameBar />
      {!framed && <div data-notices-behind-welcome className="contents" {...behindWelcome}>{strips}</div>}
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
      {/* A framed window shows the app, its sidebar and the chat or page, as one square pane under the top bar, running to
          the window's right and bottom edges. */}
      <div data-window-card={framed ? "" : undefined} {...behindWelcome}
        className={framed ? "relative flex min-w-0 flex-1 flex-col overflow-hidden bg-app" : "contents"}>
      {framed && strips}
      <div className={framed ? "relative flex min-h-0 flex-1" : "contents"}>
      <Sidebar
        open={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          menuButtonRef.current?.focus();
        }}
      />
      <CanvasStage chatId={group?.id ?? bot?.id} threadId={bot?.threadId}>
        {noEngines ? (
          <NoEngines />
        ) : group ? (
          <FromOwner key={group.id} group={group}><GroupView group={group} /></FromOwner>
        ) : bot ? (
          <OnBotDevice of={bot}><ChatView bot={bot} /></OnBotDevice>
        ) : (
          <AppEmptyMain loading={loading} notice={state.notice} say={wakingLine && t(wakingLine)} />
        )}
      </CanvasStage>
      <AnimatePresence>{macPrompt && macFrom && !noEngines && <MacEmptyMain key="mac-empty-main" from={macFrom} onClose={dismissMacPrompt} />}</AnimatePresence>
      {/* Sibling panels need distinct keys: two keyed `bot.id` collide in React's keyed reconciliation. */}
      {state.settingsOpen && bot && remoteClient && <RemoteAgentSettingsPanel bot={bot} />}
      <AnimatePresence custom={Boolean(overlayBot)}>
        {overlayBot && <BotSettingsDialog key={`settings:${overlayBot.id}`} bot={overlayBot} overlay slideIn={overlaySlidesIn} />}
      </AnimatePresence>
      <SideColumn open={sidePanelOpen} coveredByCanvas={canvasOpen} data-panel-slot={sidePanelOpen ? "open" : "closing"} className="w-[var(--side-panel-w,320px)] md:[&>aside]:animate-none!">
        {bot ? <BotSettingsDialog key={`settings:${bot.id}`} bot={bot} /> : group ? <RoomPanel key={`room:${group.id}`} group={group} />
          : panelLoading ? <PanelPlaceholder onClose={() => dispatch({ type: "toggleSettings", open: false })} /> : null}
      </SideColumn>
      <SideColumn open={inboxShown} coveredByCanvas={canvasOpen}><InboxPanel /></SideColumn>
      </div>
      </div>
      <AnimatePresence>{state.appSettingsOpen && <SettingsModal key="settings" />}</AnimatePresence>
      <BootCover busy={loading.busy && !bot && !group && !noEngines && !(returning && coverGraceOver)} hold={welcomeIncoming} first={loading.text === "app.loading.updating" ? t(loading.text) : undefined} say={wakingLine && t(wakingLine)} />
      <FailedAnswerToast />
      <ConnectAppsHost />
      <PlaceSetupHost />
      <ComputerLingerHost />
      <AnimatePresence>
        {state.shortcutsOpen && (
          <KeyboardShortcutsModal
            key="shortcuts"
            open
            onClose={() => dispatch({ type: "toggleShortcuts", open: false })}
          />
        )}
      </AnimatePresence>
      {/* After the modals: same z-50 tier, so DOM order keeps the palette on top. */}
      <CreateBotDialog />
      <NewDeviceThreadDialog />
      <CommandPalette onOpenChange={setPaletteOpen} />
      <TitleTooltips />
      {/* Blink resolves -webkit-app-region in DOM order, so this no-drag twin after the headers cuts the drawer button back out. */}
      <span
        aria-hidden
        data-drawer-button-no-drag
        style={captionChrome.noDragStyle}
        className="pointer-events-none absolute left-3 top-3 size-[30px] md:hidden"
      />
      </div>
      {/* Last child on purpose: Blink resolves -webkit-app-region in DOM order, so no-drag buttons must follow every drag region. */}
      <WindowCaptionButtons
        visible={capabilities.windowChrome === "win-caption" && Boolean(window.duskDesktop?.windowControls)}
      />
    </div>
  );
}

/** `children` sit inside the store beside the shell: a verification page's own probes (scripts/testing). */
function Application({ children }: { children?: ReactNode }) {
  const viewer = useWelcomeViewer();
  return (
    <DesktopCapabilitiesProvider>
      <StoreProvider>
        <ThreadRefsProvider>
          <Shell viewer={viewer} />
        </ThreadRefsProvider>
        <WelcomeGate viewer={viewer} />
        <BotsElsewhere />
        <IslandIntroHost />
        <CloudTimeZoneSync viewer={viewer} />
        {liveCallEnabled() && <LiveCallHost />}
        <AmbientPublisher />
        {children}
      </StoreProvider>
    </DesktopCapabilitiesProvider>
  );
}

export default function App({ children }: { children?: ReactNode } = {}) {
  const ended = useSessionEnded();
  if (ended) return <PairPage initialCode={null} reason={SESSION_ENDED_REASON} />;
  return <WorkspaceBackupRecovery><Application>{children}</Application></WorkspaceBackupRecovery>;
}
