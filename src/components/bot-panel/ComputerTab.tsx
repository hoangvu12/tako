import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { phoneApp } from "@/lib/store-app";
import { useComputers } from "@/lib/computers";
import { builtInBrowserEnabled } from "@/lib/feature-flags";
import { writeComputerPanelView, type ComputerPanelView } from "@/lib/computer-panel-view";
import { t } from "@/lib/i18n";
import { ownsCloudDesktop, type Place } from "@/lib/place";
import { useOtherServerName } from "@/lib/other-server";
import { placeHasIssue } from "@/lib/place-view";
import { useStore, type Bot } from "@/state/store";
import { useDesktopCapabilities } from "../DesktopCapabilities";
import { LocalComputerAutoWarning } from "../LocalComputerAutoWarning";
import { usePlaceViews } from "../PlaceChip";
import type { BotPatch, useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { BotServerField } from "../bot-settings/AccessSection";
import type { InlineReport } from "../ComputerPanel";
import { Card, LinkRow, NoteRow, RadioRow } from "./rows";
import { openBotSettings } from "./panel-link";
import { AsleepMascot, COMPUTER_FRAME_CLASS, COMPUTER_SCREEN_ASPECT, COMPUTER_WAKE_BUTTON_CLASS, ComputerWaking } from "./ComputerScreenMascot";
import { queueComputerWake } from "./computer-wake-queue";
import { computerLingering, LingeringScreen } from "./computer-linger";
import { TabBoundary } from "./TabBoundary";
import { LocalBrowserSection } from "./LocalBrowser";
import { NoComputerHere } from "./NoComputerHere";
import "./computer-tab.css";

const ComputerPanel = lazy(() => import("../ComputerPanel").then((module) => ({ default: module.ComputerPanel })));

type Derived = ReturnType<typeof useBotSettingsDerived>;
type ComputerChoice = `computer:${string}`;
export type PlaceChoice = "auto" | Place | "off" | ComputerChoice;
const isComputerChoice = (value: PlaceChoice): value is ComputerChoice => value.startsWith("computer:");

interface PlaceOption {
  value: PlaceChoice;
  label: string;
  hint?: string;
  disabled?: boolean;
}

const PANEL_PLACE_LABEL = { cloud: "botPanel.place.cloud", vm: "botPanel.place.vm", browser: "botPanel.place.browser" } as const;

export function useOpenComputer(bot: Pick<Bot, "id">) {
  const { dispatch } = useStore();
  return (view: ComputerPanelView = "computer") => {
    writeComputerPanelView(bot.id, view);
    dispatch({ type: "toggleComputer", open: true });
  };
}

export function usePlaceChoices(bot: Bot) {
  const { state } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const platform = capabilities.host?.platform ?? "other";
  const placeViews = usePlaceViews(bot);
  const [computers] = useComputers();
  const onComputer = bot.computer === "cloud" ? computers?.find((computer) => computer.alias === bot.vpsAlias) : undefined;
  const thisComputerGone = bot.computer === "local" && !placeViews.local.offered;
  const current: PlaceChoice = onComputer ? `computer:${onComputer.id}` : thisComputerGone ? "auto" : bot.computer ?? "auto";
  const myChrome = state.config?.browserEngine?.myChrome === true
    && (state.config?.browserProfiles ?? []).some((profile) => profile.id === bot.browserProfile && profile.browser === "chrome");
  const placeLabel = (place: Place) => (place === "browser" && myChrome ? t("botPanel.ui.settingsProfilesMyChrome")
    : place === "local" ? t(platform === "darwin" ? "botPanel.place.thisMac" : platform === "win32" ? "botPanel.place.thisPc" : "botPanel.place.thisComputer") : t(PANEL_PLACE_LABEL[place]));
  const choice = (place: Place): PlaceOption => {
    const { view, reachable } = placeViews[place];
    return { value: place, label: placeLabel(place), disabled: !reachable, hint: !reachable || placeHasIssue(view) ? view.line : undefined };
  };
  const options: PlaceOption[] = [
    { value: "auto", label: t("botPanel.ui.computerSimpleDestLetItChoose") },
    ...(placeViews.local.offered ? [choice("local")] : []),
    ...(placeViews.browser.offered || current === "browser" ? [choice("browser")] : []),
    ...(placeViews.cloud.offered && (!computers?.length || state.config?.vps?.configured || current === "cloud") ? [choice("cloud")] : []),
    ...(placeViews.cloud.offered ? (computers ?? []).map((computer): PlaceOption => ({ value: `computer:${computer.id}`, label: computer.name, hint: computer.address })) : []),
    ...(placeViews.vm.offered || current === "vm" ? [choice("vm")] : []),
    { value: "off", label: t("botPanel.place.off") },
  ];
  const liveSurface = bot.tasks?.find((task) => task.threadId === bot.threadId)?.surface;
  const usingNow = liveSurface && liveSurface !== current ? placeLabel(liveSurface) : null;
  const currentLabel = options.find((option) => option.value === current)?.label
    ?? onComputer?.name ?? (bot.computer && bot.computer !== "off" ? placeLabel(bot.computer) : undefined);
  return { options, current, currentLabel, usingNow, liveSurface, computers, thisComputerGone };
}

/** Choosing where a bot works, as the panel and its dialog both do: a place it cannot use is never chosen; this
 * computer for a bot that decides alone asks first, through `warning`. */
export function usePlacePicker(bot: Bot, derived: Derived) {
  const { dispatch } = useStore();
  const choices = usePlaceChoices(bot);
  const { current, computers, thisComputerGone } = choices;
  const [localAutoWarning, setLocalAutoWarning] = useState<{ botId: string; patch: BotPatch } | null>(null);
  const { patch, approvalMode } = derived;
  const choosePlace = (value: PlaceChoice) => {
    if (value === current && !thisComputerGone) return;
    if (isComputerChoice(value)) {
      const computer = computers?.find((one) => value === `computer:${one.id}`);
      if (computer) patch({ computer: "cloud", vpsAlias: computer.alias });
      return;
    }
    if (value === "local" && approvalMode === "auto") {
      setLocalAutoWarning({ botId: bot.id, patch: { computer: "local", acknowledgeLocalAuto: true } });
      return;
    }
    patch(value === "browser" ? { computer: "browser", browser: true } : { computer: value === "auto" ? null : value });
  };
  const warning = (
    <LocalComputerAutoWarning
      open={localAutoWarning !== null}
      onCancel={() => setLocalAutoWarning(null)}
      onConfirm={() => {
        const target = localAutoWarning;
        setLocalAutoWarning(null);
        if (!target) return;
        dispatch({ type: "updateBot", botId: target.botId, patch: target.patch });
      }}
    />
  );
  return { ...choices, choosePlace, warning };
}

export function WherePage({ bot, derived }: { bot: Bot; derived: Derived }) {
  const { options, current, usingNow, thisComputerGone, choosePlace, warning } = usePlacePicker(bot, derived);

  return (
    <>
      <Card>
        <div role="radiogroup" aria-label={t("botPanel.ui.computerSimpleWhereWorks", { name: bot.name })} className="flex flex-col divide-y divide-ink/[0.05]">
          {options.map((option) => (
            <RadioRow
              key={option.value}
              data-panel-choice={option.value}
              title={option.label}
              hint={option.hint}
              checked={current === option.value}
              disabled={option.disabled}
              onClick={() => choosePlace(option.value)}
            />
          ))}
        </div>
      </Card>
      {thisComputerGone && <p data-panel-this-computer-gone className="mx-1 text-[13px] text-ink-secondary">{t("botPanel.ui.thisComputerNotHere", { name: bot.name })}</p>}
      {usingNow && <p data-panel-using-now className="mx-1 text-[13px] text-ink-secondary">{t("botPanel.ui.computerSimpleUsingNow", { place: usingNow })}</p>}
      <BotServerField bot={bot} />
      {warning}
    </>
  );
}

/** Whether the element is in view; the live screen pauses while the panel is scrolled away or covered by layout. `leaveMs`:
 * how long it must stay out of view before it counts as gone, so a sheet's spring or a tab's slide that carries it past
 * the edge for a moment never drops and reconnects the stream. */
export function useOnScreen(element: HTMLElement | null, leaveMs = 0) {
  const [onScreen, setOnScreen] = useState(true);
  const last = useRef(true);
  useEffect(() => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      const next = Boolean(entry?.isIntersecting);
      clearTimeout(leaving);
      if (next === last.current) return;
      if (next || leaveMs === 0) setOnScreen((last.current = next));
      else leaving = setTimeout(() => setOnScreen((last.current = false)), leaveMs);
    });
    observer.observe(element);
    return () => { clearTimeout(leaving); observer.disconnect(); };
  }, [element, leaveMs]);
  return onScreen;
}
const PHONE_LEAVE_MS = 1_000;

/** The screen while the panel's code loads: already the wake button, and a click is kept for the panel to act on. */
export function AsleepScreen({ bot, off, waking = false }: { bot: Bot; off: boolean; waking?: boolean }) {
  const [queued, setQueued] = useState(waking);
  const label = t(off ? "botPanel.ui.placeViewOffShort" : "botPanel.screen.resting");
  return (
    <div data-panel-screen="" data-stage={off ? "off" : queued ? "loading" : "asleep"} aria-busy={queued || undefined} className={COMPUTER_FRAME_CLASS} style={{ aspectRatio: String(COMPUTER_SCREEN_ASPECT) }}>
      {queued ? <ComputerWaking bot={bot} /> : (
        <button type="button" data-panel-action="open-computer" disabled={off} aria-label={off ? label : t("botPanel.screen.wake")}
          onClick={() => { queueComputerWake(bot.id); setQueued(true); }} className={COMPUTER_WAKE_BUTTON_CLASS}>
          <AsleepMascot bot={bot} />
          <span className="max-w-[80%] font-medium text-ink">{label}</span>
        </button>
      )}
    </div>
  );
}


/** One small disclosure for what a person rarely needs: the computer's own words for a problem, and its settings. */
export function ComputerTab({ bot, derived }: { bot: Bot; derived: Derived }) {
  const { state, dispatch } = useStore();
  const picker = usePlacePicker(bot, derived);
  const { current, currentLabel, liveSurface, warning } = picker;
  const otherServer = useOtherServerName();
  const [screenBox, setScreenBox] = useState<HTMLElement | null>(null);
  const onScreen = useOnScreen(screenBox, phoneApp() ? PHONE_LEAVE_MS : 0);
  const [report, setReport] = useState<(InlineReport & { botId: string }) | null>(null);
  const onReport = useCallback((next: InlineReport) => setReport({ ...next, botId: bot.id }), [bot.id]);
  const cloudHost = state.config?.cloudHome === true;
  const screenOf = t(cloudHost ? "computer.screenOfCloud" : "computer.screenOf", { name: bot.name });
  const local = !cloudHost && !otherServer;
  const shown = report?.botId === bot.id ? report : null;
  const detail = shown?.detail ?? null;
  const addComputer = cloudHost;
  const ownScreen = current === "vm" || liveSurface === "vm" || ownsCloudDesktop(bot, state.config) || (!local && current !== "browser");
  const signInBrowser = state.signInFocus?.botId === bot.id && !state.signInFocus.consumed && state.signInFocus.place === "browser";
  const helpBrowser = state.computerControl[bot.id]?.help?.place === "browser";
  const [browserTakeover, setBrowserTakeover] = useState(signInBrowser);
  useEffect(() => { setBrowserTakeover(false); }, [bot.id, bot.threadId]);
  useEffect(() => { if (signInBrowser) setBrowserTakeover(true); }, [signInBrowser]);
  const wasHelpBrowser = useRef(helpBrowser);
  useEffect(() => {
    if (wasHelpBrowser.current && !helpBrowser) setBrowserTakeover(false);
    wasHelpBrowser.current = helpBrowser;
  }, [helpBrowser]);
  const browserOn = builtInBrowserEnabled(state.config);
  const showBrowser = browserOn && (!ownScreen || helpBrowser || browserTakeover);
  // opening the tab wakes the bot's own computer; one still lingering from a moment ago is already awake
  const wakesOnOpen = ownScreen && current !== "off";
  const wakeAsked = useRef<string | null>(null);
  if (wakesOnOpen && wakeAsked.current !== bot.id) {
    wakeAsked.current = bot.id;
    if (!computerLingering(bot.id)) queueComputerWake(bot.id);
  }
  const browserOnly = browserOn && !showBrowser && !addComputer && shown?.noComputer === true;

  return (
    <div data-panel-tabpanel="computer">
      {!showBrowser && !browserOnly && !local && current !== "off" && bot.browser !== false && browserOn
        && <div className="mb-3 empty:hidden"><LocalBrowserSection bot={bot} onlyWhileOpen /></div>}
      {showBrowser ? <LocalBrowserSection bot={bot} onBrowserClosed={ownScreen ? () => setBrowserTakeover(false) : undefined} /> : <>
        {browserOnly && <LocalBrowserSection bot={bot} />}
        {/* stays mounted with nothing drawn while browser-only, so a computer the bot gets later shows here */}
        <div ref={setScreenBox}>
          <LingeringScreen botId={bot.id} releaseNow={state.computerControl[bot.id]?.held === true}>
            <TabBoundary name={bot.name}>
              <Suspense fallback={<AsleepScreen bot={bot} off={current === "off"} waking={wakesOnOpen} />}>
                <ComputerPanel bot={bot} inline visible={onScreen} addComputer={addComputer} onReport={onReport} />
              </Suspense>
            </TabBoundary>
          </LingeringScreen>
        </div>
        {!browserOnly && <>
          {shown?.noComputer ? <NoComputerHere bot={bot} /> : <div className="mt-[5px] flex min-h-6 items-center justify-center">
            <span data-panel-screen-of="" className="min-w-0 truncate text-[12px] leading-4 tracking-normal text-ink/[0.56]">{screenOf}</span>
          </div>}
          {detail && <Card><NoteRow data-sheet-row="problem-detail">{detail}</NoteRow></Card>}
        </>}
      </>}
      <Card><LinkRow data-panel-link="where" onClick={() => openBotSettings(dispatch, "access", { botId: bot.id, page: "where" })}>
        {t("botPanel.ui.computerWhereLink", { name: bot.name, place: currentLabel ?? t("botPanel.ui.computerSimpleDestLetItChoose") })}
      </LinkRow></Card>
      {warning}
    </div>
  );
}
