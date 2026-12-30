import { useNoteConnectedAis } from "@/lib/ai-connected-before";
import { PhoneUpdatedLine } from "./PhoneUpdatedLine";
import { useCallback, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { MotionConfig } from "motion/react";
import { openBot, openBotThread, rereadWithoutStream, StoreProvider, useStore } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { useWarmChatImages } from "@/components/organisms/attachments/use-warm-chat-images";
import { ThreadRefsProvider } from "@/components/organisms/chat/ThreadRefs";
import { GpuFailedToast } from "@/components/organisms/voice/presets/GpuFailedToast";
import { FailedAnswerToast } from "@/components/organisms/message-cards/FailedAnswerToast";
import { say } from "@/components/molecules/Toasts";
import { DesktopCapabilitiesProvider } from "@/components/organisms/app-frame/DesktopCapabilities";
import { ForwardHost } from "@/components/organisms/forward/ForwardWindow";
import { ConnectAppsHost, connectAppsPageFor, openConnectApps } from "@/components/organisms/connect-apps";
import { closeConnectApps, connectAppsState } from "@/components/organisms/connect-apps/open";
import { effectiveLanguage, useLanguageChoice, usePageLanguage } from "@/lib/language-preference";
import { type MobileOpenTarget } from "../../../../packages/shared/mobile-link";
import { setAppAway, setAppSaysAway, setChatCovered } from "@/lib/chat-in-front";
import { registerPushForConnection } from "./connection/push";
import { ActiveConnection } from "./connection/active";
import { useConnections } from "./connection/connections";
import { useExternalPages } from "./external-pages";
import { setPresenceThread } from "./connection/presence";
import { useNotificationAvatars } from "./notification-avatars";
import { useSeenNotifications } from "./connection/seen-notifications";
import { visibleNotificationThread } from "@/state/thread-navigation";
import { NavStack } from "./NavStack";
import { ChatScreen } from "./ChatScreen";
import { DmScreen } from "./DmScreen";
import { placeForTarget, readOpenChat, rememberOpenChat, rereadDue, restoredChat } from "./open-chat-restore";
import { HomeScreen } from "./HomeScreen";
import { lastAt } from "./home/home-entry";
import { releasePressed } from "./home/opening-mark";
import { useSplitView } from "./split";
import { usePanelLink } from "@/components/organisms/bot-panel/panel-link";
import { panelOpenAction, panelOwner, SheetHost } from "./SheetHost";
import { uncoverChat } from "./back-layers";
import { Sheet } from "./Sheet";
import { t } from "@/lib/i18n";
import { whenMayLeave } from "@/lib/leave-guard";
import { systemDialogs } from "@/lib/system-dialog";
import { dismissKeyboard, useKeyboardDismiss, useKeyboardSync } from "./keyboard";
import { useNativeGlass } from "./glass/use-native-glass";
import { useNativeHomeGlass } from "./glass/home";
import { haptic } from "./haptics";
import { useChatHaptics } from "./use-chat-haptics";
import { launchOpening, usePhoneActions } from "./use-phone-actions";
import { useShortcuts } from "./shortcuts";
import { useTurnActivities } from "./use-turn-activities";
import { useOutbox } from "./outbox";
import { installPress } from "./press";
import { MessageHold } from "./MessageHold";
import { ViewerHost } from "./viewers/ViewerHost";
import { opensBrowserTakeoverDirectly, PhoneBrowserTakeover } from "./PhoneBrowserTakeover";
import { usePlatform } from "./platform";
import { usePhoneCallHold } from "./call/use-phone-call-hold";
import type { MobileSheet } from "./sheets";
import { PanelDetailsTab } from "@/components/organisms/bot-panel/panel-screens";
import { usePhoneAppearance } from "./use-phone-appearance";
import { useBrowserTakeover } from "./use-browser-takeover";
import { useAppLinks } from "./use-app-links";
import { usePhoneBack } from "./use-phone-back";

const SHEET_WARM_MS = 600;
const GONE_MS = 20_000;
export const STREAM_DOWN_READ_MS = 4000;

type Entrance = NonNullable<ComponentProps<typeof NavStack>["entrance"]>;

function Shell() {
  const platform = usePlatform();
  usePhoneCallHold();
  const { state, dispatch } = useStore();
  useNoteConnectedAis(state.instances);
  const rootRef = useRef<HTMLDivElement>(null);
  const place = useContext(ActiveConnection);
  const [kept] = useState(() => launchOpening(platform) ? null : readOpenChat(place));
  const [chat, setChat] = useState<{ id: string; entrance: Entrance } | null>(() => kept && restoredChat(kept, state) === kept ? { id: kept, entrance: "instant" } : null);
  const chatId = chat?.id ?? null;
  const split = useSplitView();
  const places = useConnections();
  const saved = useRef(places);
  saved.current = places;
  const restoring = useRef(kept);
  useEffect(() => { if (!restoring.current) rememberOpenChat(chatId, place); }, [chatId, place]);
  const [sheet, setSheet] = useState<MobileSheet | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  useWarmChatImages(state.bots);
  useNotificationAvatars(platform, state.bots, state.connected);
  usePageLanguage(effectiveLanguage(useLanguageChoice(), state.config?.language));
  useKeyboardSync(platform, rootRef);
  useExternalPages(platform);
  useKeyboardDismiss(platform, rootRef);
  const startTurnActivity = useTurnActivities(platform, state);
  const shownChat = useRef(chatId);
  shownChat.current = chatId;
  useChatHaptics(state, chatId, useCallback(() => {
    if (platform.native) void registerPushForConnection(platform, { prompt: true });
    const bot = latest.current.bots.find((one) => one.id === shownChat.current);
    if (bot) startTurnActivity(bot);
  }, [platform, startTurnActivity]));
  useOutbox();
  useEffect(() => { const root = rootRef.current; return root ? installPress(root) : undefined; }, []);

  const latest = useRef(state);
  latest.current = state;

  usePhoneAppearance(platform, sheetOpen);

  useEffect(() => { setChatCovered(chatId === null); return () => setChatCovered(false); }, [chatId]);
  useEffect(() => {
    const stops = [platform.onPause?.(() => setAppAway(true)), platform.onResume?.(() => setAppAway(false))];
    setAppSaysAway(Boolean(stops[0] && stops[1]));
    return () => { for (const stop of stops) stop?.(); setAppAway(false); setAppSaysAway(false); };
  }, [platform]);
  const viewingThread = chatId ? visibleNotificationThread(state) : null;
  useEffect(() => { setPresenceThread(viewingThread); return () => setPresenceThread(null); }, [viewingThread]);
  useSeenNotifications(platform, state.notifications, viewingThread);

  const openChat = useCallback((id: string, entrance: Entrance = "slide") => {
    const current = latest.current;
    const bot = current.bots.find((b) => b.id === id);
    if (bot) openBot(dispatch, bot);
    else dispatch({ type: "select", id });
    setChat({ id, entrance });
  }, [dispatch]);
  const tapChat = useCallback((id: string) => { haptic("openChat"); openChat(id); }, [openChat]);
  const closeChat = useCallback(() => setChat(null), []);
  const backToList = useCallback(() => { haptic("back"); setChat(null); }, []);
  const keepChat = useCallback((id: string) => setChat({ id, entrance: "slide" }), []);

  const openSheet = useCallback((next: MobileSheet) => whenMayLeave(() => {
    const panel = panelOpenAction(next);
    if (panel) dispatch(panel);
    setSheet(next);
    setSheetOpen(true);
  }), [dispatch]);
  const closeSheet = useCallback(() => whenMayLeave(() => setSheetOpen(false)), []);

  const panelLink = usePanelLink();
  const followedLink = useRef(panelLink?.nonce);
  const shownPanel = sheetOpen && sheet ? panelOwner(sheet) : null;
  useEffect(() => {
    if (!panelLink || panelLink.nonce === followedLink.current) return;
    followedLink.current = panelLink.nonce;
    if (!state.selectedId || shownPanel === state.selectedId) return;
    setSheet({ kind: "profile", id: state.selectedId });
    setSheetOpen(true);
  }, [panelLink, shownPanel, state.selectedId]);

  const sayWhyClosed = useCallback((id: string) => {
    const lost = latest.current.lostRows[id];
    if (lost) say(t("otherDevice.gone", lost), { kind: "device-gone", tone: "error", ms: GONE_MS });
  }, []);
  const { takeover, openTakeover, closeTakeover, isShowingSignIn } = useBrowserTakeover({ platform, rootRef, state, dispatch, onOwnerGone: sayWhyClosed });

  const lastComputerRequest = useRef(state.computerTabRequest);
  useEffect(() => {
    if (state.computerTabRequest === lastComputerRequest.current) return;
    lastComputerRequest.current = state.computerTabRequest;
    if (!state.settingsOpen) return;
    if (state.signInFocus?.place === "browser" && (!state.signInFocus.consumed || isShowingSignIn(state.signInFocus.requestId))) return;
    const targetId = (state.signInFocus && !state.signInFocus.consumed ? state.signInFocus.botId : null)
      ?? state.selectedId
      ?? shownChat.current;
    if (!targetId) return;
    setSheet((current) => (current?.kind === "computer" && current.botId === targetId ? current : { kind: "computer", botId: targetId }));
    setSheetOpen(true);
  }, [state.computerTabRequest, state.settingsOpen, state.selectedId, state.signInFocus, isShowingSignIn]);

  const [desktopOnly, setDesktopOnly] = useState(false);
  useEffect(() => {
    if (!state.appSettingsOpen) return;
    dispatch({ type: "toggleAppSettings", open: false });
    const section = state.appSettingsSection;
    if (section === "voice" || section === "permissions") openSheet({ kind: "settings", page: section });
    else {
      const dialogs = systemDialogs();
      if (dialogs) {
        void dialogs.alert({
          title: t("mobile.desktopOnly.title"),
          message: t("mobile.desktopOnly.body"),
          confirmLabel: t("mobile.desktopOnly.done"),
          singleAction: true,
        });
      } else {
        setDesktopOnly(true);
      }
    }
  }, [state.appSettingsOpen, state.appSettingsSection, dispatch, openSheet]);

  useEffect(() => {
    if (!state.pluginsOpen) return;
    openConnectApps(connectAppsPageFor(state.pluginsSurface));
    dispatch({ type: "togglePlugins", open: false });
  }, [state.pluginsOpen, state.pluginsSurface, dispatch]);

  const wasSheetOpen = useRef(sheetOpen);
  useEffect(() => {
    if (wasSheetOpen.current && !sheetOpen && connectAppsState().open) closeConnectApps();
    wasSheetOpen.current = sheetOpen;
  }, [sheetOpen]);

  const openTarget = useCallback((target: MobileOpenTarget) => whenMayLeave(() => {
    const id = target.botId;
    const elsewhere = id ? placeForTarget(target.environmentId, saved.current.connections, place) : null;
    if (id && elsewhere) { rememberOpenChat(id, elsewhere); void saved.current.switchTo(elsewhere); return; }
    uncoverChat();
    if (id) {
      restoring.current = null;
      const bot = latest.current.bots.find((b) => b.id === id);
      if (bot && target.threadId) { openBotThread(dispatch, bot, target.threadId, true); setChat({ id: bot.id, entrance: "instant" }); }
      else openChat(id, "instant");
      if (target.messageId && target.threadId) dispatch({ type: "focusMessage", threadId: target.threadId, messageId: target.messageId });
    }
    if (target.view === "computer" && target.botId) {
      const targetBot = latest.current.bots.find((b) => b.id === target.botId);
      if (targetBot && opensBrowserTakeoverDirectly(targetBot, latest.current)) openTakeover(targetBot.id);
      else openSheet({ kind: "computer", botId: target.botId });
    }
    else if (target.view === "profile" && id) openSheet({ kind: "profile", id });
    else if (target.view === "settings") openSheet({ kind: "settings" });
    else if (target.view === "notifications") openSheet({ kind: "notifications" });
    else if (target.view === "routines") openSheet({ kind: "routines", botId: target.botId });
  }), [dispatch, openTakeover, openChat, openSheet, place]);

  useAppLinks({ platform, dispatch, openTarget, latest, saved, place, onChat: keepChat });
  const tapWaiting = usePhoneActions(platform, state, dispatch, openTarget, { place, connections: places.connections, loaded: places.loaded, switchTo: places.switchTo });
  useEffect(() => {
    const id = restoring.current;
    if (!id) return;
    if (tapWaiting() || launchOpening(platform)) { restoring.current = null; return; }
    const restored = restoredChat(id, latest.current);
    if (restored === "wait") return;
    restoring.current = null;
    if (restored && (shownChat.current === null || shownChat.current === restored)) { dispatch({ type: "select", id: restored }); setChat({ id: restored, entrance: "instant" }); }
    else rememberOpenChat(shownChat.current, place);
  }, [state.hydrated, state.source, state.bots, dispatch, place, platform, tapWaiting]);

  useShortcuts({ platform, state, dispatch, place, connections: places.connections, loaded: places.loaded, switchTo: places.switchTo, openChat });

  const dmOpen = state.dm !== null;
  usePhoneBack({ platform, chatId, dmOpen, dispatch, onLeaveChat: closeChat });

  useEffect(() => platform.onResume?.(() => { if (chatId) dispatch({ type: "select", id: chatId }); }), [platform, chatId, dispatch]);
  const streamDown = state.hydrated === true && state.connected === false;
  useEffect(() => {
    if (!chatId || !streamDown) return;
    const read = setInterval(() => { if (rereadDue(latest.current, document.hidden)) rereadWithoutStream(); }, STREAM_DOWN_READ_MS);
    return () => clearInterval(read);
  }, [chatId, streamDown]);

  useEffect(() => {
    if (!chatId) return;
    const warm = setTimeout(() => { void PanelDetailsTab.preload().catch(() => {}); }, SHEET_WARM_MS);
    return () => clearTimeout(warm);
  }, [chatId]);

  const wasSplit = useRef(split);
  useEffect(() => {
    if (wasSplit.current === split) return;
    wasSplit.current = split;
    if (shownChat.current) setChat({ id: shownChat.current, entrance: "instant" });
  }, [split]);
  const lastShown = useRef(chatId);
  if (chatId) lastShown.current = chatId;
  useEffect(() => {
    if (!split || chatId || restoring.current || !state.hydrated) return;
    const last = lastShown.current ?? readOpenChat(place);
    const listed = state.bots.filter((b) => !b.hidden);
    const next = (last && listed.some((owner) => owner.id === last) ? last : null)
      ?? listed.reduce<{ id: string; at: number } | null>((best, owner) => { const at = lastAt(owner); return !best || at > best.at ? { id: owner.id, at } : best; }, null)?.id;
    if (next) openChat(next, "instant");
  }, [split, chatId, state.hydrated, state.bots, place, openChat]);

  const bot = chatId ? state.bots.find((b) => b.id === chatId) : undefined;
  useEffect(() => { if (chatId && state.hydrated && !bot) { setChat(null); sayWhyClosed(chatId); } }, [chatId, state.hydrated, bot, sayWhyClosed]);

  const [glassHeld, setGlassHeld] = useState(false);
  if (bot && !glassHeld) setGlassHeld(true);
  const pageSettled = useCallback((shown: boolean) => { if (!shown) setGlassHeld(false); releasePressed(); }, []);
  const slideGlass = useNativeGlass(platform, rootRef, (Boolean(bot) || glassHeld) && !dmOpen);
  useNativeHomeGlass(platform, rootRef);
  const leaveChat = useCallback(() => { if (rootRef.current) dismissKeyboard(platform, rootRef.current); }, [platform]);

  const page = bot ? (
    <ChatScreen
      bot={bot}
      onBack={backToList}
      onOpenChat={tapChat}
      split={split}
      onProfile={() => openSheet({ kind: "profile", id: bot.id })}
      onComputer={(onlyToLook) => {
        if (!onlyToLook && opensBrowserTakeoverDirectly(bot, state)) openTakeover(bot.id);
        else openSheet({ kind: "computer", botId: bot.id });
      }}
    />
  ) : null;

  const closeDm = () => dispatch({ type: "closeDm" });
  const underTheDm = (under: ReactNode) => (
    <NavStack
      base={under}
      page={state.dm && <DmScreen dm={state.dm} onBack={closeDm} onMessage={(id) => { closeDm(); openChat(id, "instant"); }} />}
      pageKey={state.dm ? "dm" : null}
      onBack={closeDm}
    />
  );

  return (
    <div ref={rootRef} className="tako-mobile relative">
      {split ? (
        <div className="mobile-split flex h-full">
          <div data-split-list="" className="relative h-full shrink-0">
            <HomeScreen onOpenChat={tapChat} onOpenSheet={openSheet} activeId={chatId} />
          </div>
          <div key={chatId ?? ""} data-split-chat="" className="relative h-full min-w-0 flex-1 bg-app">{underTheDm(page)}</div>
        </div>
      ) : underTheDm(
        <NavStack
          ignoresBackGesture={dmOpen}
          base={<HomeScreen onOpenChat={tapChat} onOpenSheet={openSheet} />}
          page={page}
          pageKey={page ? chatId : null}
          entrance={chat?.entrance}
          onBack={backToList}
          onKeep={keepChat}
          onSettled={pageSettled}
          onSlide={slideGlass}
          onLeave={leaveChat}
        />,
      )}
      <SheetHost sheet={sheet} open={sheetOpen} onClose={closeSheet} onOwnerGone={sayWhyClosed} onOpenSheet={openSheet} onOpenChat={(id) => { closeSheet(); tapChat(id); }} />
      <FailedAnswerToast onOpen={openTarget} />
      <GpuFailedToast />
      <ConnectAppsHost />
      <ForwardHost />
      <MessageHold rootRef={rootRef} />
      <ViewerHost rootRef={rootRef} />
      {takeover && <OnBotDevice of={takeover.bot}><PhoneBrowserTakeover bot={takeover.bot} signIn={takeover.signIn} onClose={closeTakeover} /></OnBotDevice>}
      <PhoneUpdatedLine />
      <Sheet open={desktopOnly} onClose={() => setDesktopOnly(false)} title={t("mobile.desktopOnly.title")}>
        <div className="px-5 pb-[calc(var(--m-safe-bottom)+16px)]">
          <p className="text-lead leading-6 text-ink-secondary">{t("mobile.desktopOnly.body")}</p>
          <Button look="primary" size="page" onClick={() => setDesktopOnly(false)} className="mt-5 w-full">{t("mobile.desktopOnly.done")}</Button>
        </div>
      </Sheet>
    </div>
  );
}

export function MobileApp() {
  return (
    <MotionConfig reducedMotion="user">
      <DesktopCapabilitiesProvider>
        <StoreProvider>
          <ThreadRefsProvider>
            <Shell />
          </ThreadRefsProvider>
        </StoreProvider>
      </DesktopCapabilitiesProvider>
    </MotionConfig>
  );
}
