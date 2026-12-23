import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { phoneApp } from "@/lib/store-app";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { OnBotDevice } from "../OnBotDevice";
import type { InlineReport } from "../ComputerPanel";
import { AsleepMascot, COMPUTER_FRAME_CLASS, COMPUTER_SCREEN_ASPECT, COMPUTER_WAKE_BUTTON_CLASS, ComputerWaking } from "./ComputerScreenMascot";
import { queueComputerWake } from "./computer-wake-queue";
import { computerLingering, LingeringScreen } from "./computer-linger";
import { NoComputerHere } from "./NoComputerHere";
import { Card, NoteRow } from "./rows";
import { TabBoundary } from "./TabBoundary";
import "./computer-tab.css";

const ComputerPanel = lazy(() => import("../ComputerPanel").then((module) => ({ default: module.ComputerPanel })));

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

/** The screen of the bot's own computer. `wakes`: it wakes as this opens; one still lingering from a moment ago is awake
 * already. `quiet`: with no computer here it draws nothing, though it stays, so one the bot gets later shows. */
export function OwnComputer({ bot, wakes, quiet = false, onHasComputer }: { bot: Bot; wakes: boolean; quiet?: boolean; onHasComputer?: (has: boolean) => void }) {
  const { state } = useStore();
  const [screenBox, setScreenBox] = useState<HTMLElement | null>(null);
  const onScreen = useOnScreen(screenBox, phoneApp() ? PHONE_LEAVE_MS : 0);
  const [report, setReport] = useState<InlineReport | null>(null);
  const noComputer = report?.noComputer === true;
  useEffect(() => { onHasComputer?.(!noComputer); }, [noComputer, onHasComputer]);
  const wakeAsked = useRef(false);
  if (wakes && !wakeAsked.current) {
    wakeAsked.current = true;
    if (!computerLingering(bot.id)) queueComputerWake(bot.id);
  }
  return (
    <>
      <div ref={setScreenBox}>
        <LingeringScreen botId={bot.id} releaseNow={state.computerControl[bot.id]?.held === true}>
          <TabBoundary name={bot.name}>
            <Suspense fallback={<AsleepScreen bot={bot} off={bot.computer === "off"} waking={wakes} />}>
              <OnBotDevice of={bot}><ComputerPanel bot={bot} visible={onScreen} onReport={setReport} /></OnBotDevice>
            </Suspense>
          </TabBoundary>
        </LingeringScreen>
      </div>
      {!(quiet && noComputer) && <>
        {noComputer ? <NoComputerHere bot={bot} /> : <div className="mt-[5px] flex min-h-6 items-center justify-center">
          <span data-panel-screen-of="" className="min-w-0 truncate text-[12px] leading-4 tracking-normal text-ink/[0.56]">{t("computer.screenOf", { name: bot.name })}</span>
        </div>}
        {report?.detail && <Card><NoteRow data-sheet-row="problem-detail">{report.detail}</NoteRow></Card>}
      </>}
    </>
  );
}
