import { useEffect, useRef, useState, type RefObject } from "react";
import { AnimatePresence, useIsPresent } from "motion/react";
import { useStore, type AppSettingsSection } from "@/state/store";
import { t } from "@/lib/i18n";
import { trailNavigation } from "@/lib/trail";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import { useMediaQuery } from "@/lib/use-media-query";
import { REDUCED, SHEET_EXIT, sheetLeave, WIPE } from "@/lib/motion-presets";
import { SettingsAhead } from "./SettingsAhead";
import { Pressable } from "@/components/atoms/Pressable";
import { MotionDiv, useMotionReduced } from "@/components/molecules/SheetMotion";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { phoneAppEnabled } from "@/lib/feature-flags";
import { useKeyFocus } from "@/components/organisms/keys/key-focus";
import { companionBridge } from "@/lib/companion-bridge";
import { CompanionSection } from "@/components/organisms/phone-setup/CompanionSection";
import { ServerPairingCard } from "@/components/organisms/computers/ServerPairingCard";
import { MobilePairingCard } from "@/components/organisms/phone-setup/MobilePairingCard";
import { Icon } from "@/components/atoms/icons/Icon";
import { SIMPLE_BUTTONS } from "@/components/molecules/SettingsPrimitives";
import { leavingIsHeld, whenMayLeave } from "@/lib/leave-guard";
import { PaneHeader, PanelSections, SubPageContext, WipeStack, type SubPage } from "@/components/molecules/ListRows";
import {
  AdvancedIndex, AdvancedPageView, ComputerPane, GeneralPane, ModelsPane, TextingPane, UpdatesPane, UsagePane, VaultPane,
  advancedTitle, type RemoteAccessCards,
} from "./SettingsPanes";
import { PAGE_OPENED_BY_SECTION } from "../../../../../../packages/shared/app-places";
import { MarkedLabelContext } from "./settings-spot";
import { ADVANCED_PAGES, SETTINGS_PANES, consumeBotTarget, consumeVoiceServiceTarget, openBotSettings, settingsLocation, useBotTarget, type AdvancedPage, type SettingsPane } from "@/lib/open-settings";
import type { LocaleKey } from "@/locales";
import { VaultNewItem } from "@/components/organisms/keys/LoginsSettings";
import { PermissionsPane } from "@/components/organisms/permissions/PermissionsSettings";
import { VoiceInputSettings } from "@/components/organisms/voice/VoiceInputSettings";
import { StoragePane } from "./StoragePane";
import { BotsPane, targetPages } from "@/components/organisms/bot-panel/SettingsBots";
import { OnSettingsDevice, SettingsDevicePicker } from "./SettingsDevice";
import { useHiddenAis } from "@/state/server-data/ai-apps";
import { useModelCompanies } from "@/state/server-data/model-companies";
import "@/styles/settings.css";

const RAIL_GROUPS: ReadonlyArray<{ id: string; labelKey: LocaleKey; panes: readonly SettingsPane[] }> = [
  { id: "you", labelKey: "settings.rail.you", panes: ["general", "voice"] },
  { id: "bots", labelKey: "settings.rail.yourBots", panes: ["permissions", "computer", "texting", "vault", "models", "bots"] },
  { id: "app", labelKey: "settings.rail.thisApp", panes: ["usage", "storage", "updates", "advanced"] },
];

const sectionPage = (section: AppSettingsSection) => (section in PAGE_OPENED_BY_SECTION ? PAGE_OPENED_BY_SECTION[section as keyof typeof PAGE_OPENED_BY_SECTION] : undefined);

export function revealSettingsBlock(
  scroller: Parameters<typeof scrollWithin>[0] & { querySelector: (selector: string) => Parameters<typeof scrollWithin>[1] | null },
  section: AppSettingsSection,
  lead: boolean,
): void {
  const block = lead ? null : scroller.querySelector(`[data-settings-block="${section}"]`);
  if (!block) { scroller.scrollTop = 0; return; }
  const top = block.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  if (top + (block.offsetHeight ?? 0) <= scroller.clientHeight) scroller.scrollTop = 0;
  else scrollWithin(scroller, block);
}

function ScrollThumb({ scroller, watch }: { scroller: RefObject<HTMLDivElement | null>; watch: string }) {
  const thumb = useScrollThumb(scroller, watch);
  if (!thumb) return null;
  return (
    <div role="presentation" className="settings-scrollbar" data-scrolling={thumb.scrolling ? "" : undefined}>
      <div style={{ top: thumb.top, height: thumb.height }} />
    </div>
  );
}

function useScrollThumb(scroller: RefObject<HTMLDivElement | null>, key: string) {
  const [thumb, setThumb] = useState<{ top: number; height: number; scrolling: boolean } | null>(null);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const measure = (scrolling: boolean) => {
      const { scrollHeight, clientHeight, scrollTop } = element;
      if (scrollHeight <= clientHeight + 1) { setThumb(null); return; }
      const track = clientHeight - 6;
      const height = Math.max(20, (clientHeight / scrollHeight) * track);
      setThumb({ top: (scrollTop / (scrollHeight - clientHeight)) * (track - height), height, scrolling });
    };
    const onScroll = () => {
      measure(true);
      clearTimeout(timer);
      timer = setTimeout(() => measure(false), 800);
    };
    measure(false);
    element.addEventListener("scroll", onScroll, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure(false));
    observer?.observe(element);
    if (element.firstElementChild) observer?.observe(element.firstElementChild);
    return () => {
      clearTimeout(timer);
      element.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, [scroller, key]);
  return thumb;
}

const ofOneDevice = (pane: SettingsPane, page: AdvancedPage | undefined, subPage: string | undefined) => (pane === "models" && subPage !== "keys") || page !== undefined;

function ModelsAskedAhead() {
  useModelCompanies();
  useHiddenAis();
  return null;
}

export function SettingsModal() {
  const { state, dispatch } = useStore();
  const present = useIsPresent();
  const ownerOrAdmin = useOwnerOrAdmin();

  const panes = SETTINGS_PANES.filter((pane) => pane.id !== "texting" || phoneAppEnabled());

  const wanted = { request: state.appSettingsRequest, section: state.appSettingsSection, markedLabel: state.appSettingsMarkedLabel, otherDevice: state.appSettingsOtherDevice };
  const [followed, setFollowed] = useState(wanted);
  const [refused, setRefused] = useState<number | null>(null);
  const asked = state.appSettingsRequest;
  if (asked !== followed.request && asked !== refused) {
    if (leavingIsHeld()) setRefused(asked);
    else setFollowed(wanted);
  }
  const wantedBot = useBotTarget();
  const botTarget = leavingIsHeld() ? null : wantedBot;
  useEffect(() => {
    if (refused === null) return;
    consumeBotTarget();
    consumeVoiceServiceTarget();
    whenMayLeave(() => { if (wantedBot) dispatch(openBotSettings(wantedBot)); else setFollowed(wanted); });
  }, [refused]);
  const [localNav, setLocalNav] = useState<{ request: number; section: AppSettingsSection } | null>(null);
  const moved = localNav?.request === followed.request ? localNav : null;
  const requested = moved ? moved.section : followed.section;
  const spot = moved ? undefined : followed.markedLabel;
  const [botId, setBotId] = useState(botTarget?.id);
  const bot = state.bots.find((entry) => entry.id === (botTarget?.id ?? botId));
  const at = settingsLocation(requested !== "bots" || bot ? requested : "general");
  const pane = panes.some((entry) => entry.id === at.pane) ? at.pane : "general";
  const railPanes = panes.filter((entry) => entry.rail !== false || entry.id === pane);
  const page = pane === "advanced" ? at.page : undefined;
  const paneEntry = SETTINGS_PANES.find((entry) => entry.id === pane)!;
  useEffect(() => { trailNavigation("settings", { pane, page, section: requested }); }, [pane, page, requested]);

  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const openedOn = useRef(pane);
  const paneSwapped = pane !== openedOn.current;

  const paneKey = `${pane}:${page ?? ""}`;
  const botPages = (): SubPage[] => botTarget && bot ? targetPages(botTarget, bot) : [];
  const linkedPage = (section: AppSettingsSection): SubPage[] => {
    if (section === "bots") return botPages();
    const target = sectionPage(section);
    const place = settingsLocation(section);
    const home = place.page ? ADVANCED_PAGES.find((entry) => entry.id === place.page)?.sections : SETTINGS_PANES.find((entry) => entry.id === place.pane)?.sections;
    if (!target || home?.[0] === section) return [];
    return [{ id: target.id, title: t(target.title) }];
  };
  const [sub, setSub] = useState<{ key: string; stack: SubPage[] }>(() => ({ key: paneKey, stack: linkedPage(requested) }));
  const [device, setDevice] = useState({ request: followed.request, picked: followed.otherDevice });
  if (device.request !== followed.request) setDevice({ request: followed.request, picked: followed.otherDevice });
  const phone = useMediaQuery(PHONE_SETTINGS);
  const [phoneList, setPhoneList] = useState(() => requested === "general");
  const [linked, setLinked] = useState(requested);
  if (linked !== requested) {
    setLinked(requested);
    setSub({ key: paneKey, stack: linkedPage(requested) });
    setPhoneList(false);
  }
  const [seenBot, setSeenBot] = useState(0);
  if (botTarget && botTarget.nonce !== seenBot) {
    setSeenBot(botTarget.nonce);
    setBotId(botTarget.id);
    if (pane === "bots") setSub({ key: paneKey, stack: botPages() });
  }
  useEffect(() => {
    if (botTarget) consumeBotTarget();
  }, [botTarget]);
  const stack = sub.key === paneKey ? sub.stack : [];

  const keyFocus = useKeyFocus();
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const lead = paneEntry.sections[0] === requested || (page !== undefined && ADVANCED_PAGES.find((entry) => entry.id === page)?.sections[0] === requested)
      || sectionPage(requested) !== undefined;
    if (!spot) revealSettingsBlock(scroller, requested, lead && !keyFocus);
  }, [requested, pane, page, paneEntry, keyFocus, spot]);

  const close = () => dispatch({ type: "toggleAppSettings", open: false });
  const go = (section: AppSettingsSection) => {
    whenMayLeave(() => {
      setPhoneList(false);
      setLocalNav({ request: followed.request, section });
    });
  };
  const reduced = useMotionReduced();

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    dialog?.focus();
    const nested = () => Boolean(dialog && ([...dialog.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')]
      .some((child) => child !== dialog && child.getClientRects().length)
      || [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].some((other) => !other.contains(dialog) && !dialog.contains(other) && other.getClientRects().length)));
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || nested()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        dispatch({ type: "toggleAppSettings", open: false });
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled], [tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'),
      ).filter((element) => element.checkVisibility());
      if (focusable.length === 0) { event.preventDefault(); dialog.focus(); return; }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialog || !dialog.contains(active))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (active === last || !dialog.contains(active))) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previousFocus?.focus();
    };
  }, [dispatch]);

  const remoteAccess: RemoteAccessCards = {
    // Security: the server decides who may pair (an owner or admin session), not this gate.
    phones: companionBridge() ? <CompanionSection /> : <MobilePairingCard />,
    elsewhere: <ServerPairingCard />,
  };

  const renderBody = (at: AdvancedPage | undefined) => {
    switch (pane) {
      case "general": return <GeneralPane />;
      case "voice": return <VoiceInputSettings />;
      case "texting": return <TextingPane remoteAccess={remoteAccess} />;
      case "computer": return <ComputerPane remoteAccess={remoteAccess} />;
      case "permissions": return <PermissionsPane />;
      case "vault": return <VaultPane />;
      case "models": return <ModelsPane />;
      case "bots": return bot && <BotsPane bot={bot} onDone={close} />;
      case "usage": return <UsagePane />;
      case "storage": return <StoragePane />;
      case "updates": return <UpdatesPane />;
      case "advanced": return at
        ? <AdvancedPageView page={at} />
        : <AdvancedIndex onOpen={(next) => go(ADVANCED_PAGES.find((entry) => entry.id === next)!.sections[0]!)} />;
    }
  };

  const headingId = `settings-panel-${pane}-heading`;
  const layer = (key: string) => {
    const { at, pages } = JSON.parse(key) as { at: AdvancedPage | null; pages: SubPage[] };
    const top = pages.at(-1);
    const nav = {
      at: top?.id,
      stack: pages,
      open: (id: string, title: string, inPlaceOfThisPage = false) => whenMayLeave(() => setSub({ key: paneKey, stack: [...pages.slice(0, inPlaceOfThisPage ? -1 : undefined).filter((page) => page.id !== id), { id, title }] })),
      back: () => whenMayLeave(() => setSub({ key: paneKey, stack: pages.slice(0, -1) })),
    };
    const onBack = top && pane === "bots" && pages.length === 1 ? close : top ? nav.back : at ? () => go("advanced") : phone ? () => setPhoneList(true) : undefined;
    return (
      <>
        <PaneHeader
          title={top?.title ?? (at ? advancedTitle(at) : t(paneEntry.labelKey))}
          headingId={headingId}
          onBack={onBack}
          backLabel={!top && at ? t("settings.advanced.back") : !top && phone ? t("settings.title") : undefined}
        >
          {pane === "vault" && !top && <div data-settings-header-actions=""><VaultNewItem /></div>}
          {ofOneDevice(pane, at ?? undefined, top?.id) && <SettingsDevicePicker picked={device.picked} onPick={(picked) => setDevice({ ...device, picked })} />}
        </PaneHeader>
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          <div ref={scrollRef} data-wipe-scroll="" data-settings-scroll="" className="settings-scroll">
            <div className={cn("settings-pane", SIMPLE_BUTTONS, "[&_.uppercase]:normal-case [&_.uppercase]:tracking-normal")}>
              <SubPageContext.Provider value={nav}><PanelSections className="contents">{ofOneDevice(pane, at ?? undefined, top?.id) ? <OnSettingsDevice picked={device.picked}>{renderBody(at ?? undefined)}</OnSettingsDevice> : renderBody(at ?? undefined)}</PanelSections></SubPageContext.Provider>
            </div>
          </div>
          <ScrollThumb scroller={scrollRef} watch={`${paneKey}:${pages.length}`} />
        </div>
      </>
    );
  };

  const listShown = phone && phoneList;
  const nav = (
    <nav aria-label={t("settings.grok.navAria")} className="settings-nav">
      <div className="settings-phone-head">
        <h2 className="settings-phone-title">{t("settings.title")}</h2>
        <button type="button" onClick={close} aria-label={t("settings.grok.close")} className="settings-phone-close">
          <Icon name="close" size={18} />
        </button>
      </div>
      {RAIL_GROUPS.map((group) => {
        const entries = group.panes.flatMap((id) => railPanes.filter((entry) => entry.id === id));
        if (!entries.length) return null;
        return (
          <div key={group.id} role="group" aria-label={t(group.labelKey)} data-settings-rail-group={group.id} className="settings-nav-group">
            <p aria-hidden="true" className="settings-nav-label">{t(group.labelKey)}</p>
            <div className="settings-nav-list">
              {entries.map((entry) => {
                const current = entry.id === pane && !phone;
                return (
                  <Pressable
                    key={entry.id}
                    data-settings-page={entry.id}
                    aria-current={current ? "page" : undefined}
                    aria-controls={current ? `settings-panel-${entry.id}` : undefined}
                    onClick={() => go(entry.sections[0]!)} className="settings-nav-item">
                    <Icon name={entry.icon} size={phone ? 20 : 16} className="text-ink-secondary" />
                    <span>{t(entry.labelKey)}</span>
                    <Icon name="chevron-right" size={14} className="settings-nav-chevron" />
                  </Pressable>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
  const panel = (
    <section id={`settings-panel-${pane}`} aria-labelledby={headingId} className="settings-panel">
      <button type="button" onClick={close} aria-label={t("settings.grok.close")} className="settings-close">
        <Icon name="close" size={14} />
      </button>
      <div key={pane} className={cn("flex min-h-0 flex-1 flex-col", paneSwapped && !phone && "settings-pane-swap")}>
        <MarkedLabelContext value={spot && t(spot)}>
          <WipeStack at={JSON.stringify({ at: page ?? null, pages: stack })} depth={(page ? 1 : 0) + stack.length} group={pane} layer={layer} />
        </MarkedLabelContext>
      </div>
    </section>
  );
  const phoneView = (view: "list" | "pane") => (
    <MotionDiv
      key={view}
      custom={view === "pane" ? 1 : -1}
      variants={reduced ? PHONE_FADE : PHONE_PUSH}
      initial="enter"
      animate="center"
      exit="exit"
      className="settings-phone-view"
    >
      {view === "list" ? nav : panel}
    </MotionDiv>
  );

  return (
    <div
      className="settings-scrim"
      data-settings-sheet
      data-settings-look="simple"
      data-leaving={present ? undefined : ""}
      inert={!present}
      onMouseDown={(event) => event.target === event.currentTarget && close()}
    >
      {ownerOrAdmin !== false && <ModelsAskedAhead />}
      <MotionDiv
        aria-hidden="true"
        className="settings-backdrop"
        initial={false}
        exit={{ opacity: 0, transition: SHEET_EXIT }}
        onMouseDown={close}
      />
      <MotionDiv
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("settings.title")}
        tabIndex={-1}
        data-phone-view={phone ? (listShown ? "list" : "pane") : undefined}
        className="settings-dialog"
        initial={false}
        exit={sheetLeave()}
      >
        <SettingsAhead />
        <div className="settings-layout">
          {phone ? (
            <AnimatePresence initial={false} custom={listShown ? -1 : 1}>
              {phoneView(listShown ? "list" : "pane")}
            </AnimatePresence>
          ) : <>{nav}{panel}</>}
        </div>
      </MotionDiv>
    </div>
  );
}

const PHONE_SETTINGS = "(max-width: 639.98px)";

const PHONE_PUSH = {
  enter: (direction: number) => ({ x: direction > 0 ? WIPE.pushFrom : WIPE.popFrom, zIndex: direction > 0 ? 1 : 0 }),
  center: { x: "0%", transition: { duration: WIPE.duration + 0.06, ease: WIPE.ease } },
  exit: (direction: number) => (direction > 0
    ? { x: WIPE.popFrom, zIndex: 0, transition: { duration: WIPE.duration + 0.06, ease: WIPE.ease } }
    : { x: WIPE.pushFrom, zIndex: 1, transition: { duration: WIPE.duration + 0.06, ease: WIPE.ease } }),
};

const PHONE_FADE = {
  enter: { opacity: 0 },
  center: { opacity: 1, transition: REDUCED },
  exit: { opacity: 0, transition: REDUCED },
};
