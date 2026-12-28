import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { phoneApp } from "@/lib/store-app";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import type { InlineReport } from "./ComputerProblemLine";
import { AsleepMascot, COMPUTER_FRAME_CLASS, COMPUTER_SCREEN_ASPECT, COMPUTER_WAKE_BUTTON_CLASS, ComputerWaking } from "./ComputerScreenMascot";
import { queueComputerWake } from "./computer-wake-queue";
import { computerLingering, LingeringScreen } from "./computer-linger";
import { NoComputerHere } from "./NoComputerHere";
import { Card } from "@/components/molecules/RowGroup";
import { NoteRow } from "@/components/molecules/Row";
import { TabBoundary } from "@/components/molecules/TabBoundary";
import "./computer-tab.css";

const ComputerPanel = lazy(() => import("./ComputerPanel").then((module) => ({ default: module.ComputerPanel })));

export function useOnScreen(element: HTMLElement | null, goneAfterMs = 0) {
  const [onScreen, setOnScreen] = useState(true);
  const last = useRef(true);
  useEffect(() => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      const next = Boolean(entry?.isIntersecting);
      clearTimeout(leaving);
      if (next === last.current) return;
      if (next || goneAfterMs === 0) setOnScreen((last.current = next));
      else leaving = setTimeout(() => setOnScreen((last.current = false)), goneAfterMs);
    });
    observer.observe(element);
    return () => { clearTimeout(leaving); observer.disconnect(); };
  }, [element, goneAfterMs]);
  return onScreen;
}
const PHONE_LEAVE_MS = 1_000;

export function ComputerPanelLoading({ bot, waking = false }: { bot: Bot; waking?: boolean }) {
  const [queued, setQueued] = useState(waking);
  return (
    <div data-panel-screen="" data-stage={queued ? "loading" : "asleep"} aria-busy={queued || undefined} className={COMPUTER_FRAME_CLASS} style={{ aspectRatio: String(COMPUTER_SCREEN_ASPECT) }}>
      {queued ? <ComputerWaking bot={bot} /> : (
        <Pressable data-panel-action="open-computer" aria-label={t("botPanel.screen.wake")}
          onClick={() => { queueComputerWake(bot.id); setQueued(true); }} className={COMPUTER_WAKE_BUTTON_CLASS}>
          <AsleepMascot bot={bot} />
          <span className="max-w-[80%] font-medium text-ink">{t("botPanel.screen.resting")}</span>
        </Pressable>
      )}
    </div>
  );
}

export function OwnComputer({ bot, wakeOnOpen, quiet = false, onHasComputer }: { bot: Bot; wakeOnOpen: boolean; quiet?: boolean; onHasComputer?: (has: boolean) => void }) {
  const { state } = useStore();
  const [screenBox, setScreenBox] = useState<HTMLElement | null>(null);
  const onScreen = useOnScreen(screenBox, phoneApp() ? PHONE_LEAVE_MS : 0);
  const [report, setReport] = useState<InlineReport | null>(null);
  const noComputer = report?.noComputer === true;
  useEffect(() => { onHasComputer?.(!noComputer); }, [noComputer, onHasComputer]);
  const wakeAsked = useRef(false);
  if (wakeOnOpen && !wakeAsked.current) {
    wakeAsked.current = true;
    if (!computerLingering(bot.id)) queueComputerWake(bot.id);
  }
  return (
    <>
      <div ref={setScreenBox}>
        <LingeringScreen botId={bot.id} releaseNow={state.computerControl[bot.id]?.held === true}>
          <TabBoundary name={bot.name}>
            <Suspense fallback={<ComputerPanelLoading bot={bot} waking={wakeOnOpen} />}>
              <OnBotDevice of={bot}><ComputerPanel bot={bot} visible={onScreen} onReport={setReport} /></OnBotDevice>
            </Suspense>
          </TabBoundary>
        </LingeringScreen>
      </div>
      {!(quiet && noComputer) && <>
        {noComputer ? <NoComputerHere bot={bot} /> : <div className="mt-[5px] flex min-h-6 items-center justify-center">
          <span data-panel-screen-of="" className="min-w-0 truncate text-small tracking-normal text-ink/[0.56]">{t("computer.screenOf", { name: bot.name })}</span>
        </div>}
        {report?.detail && <Card><NoteRow data-selectable="" data-sheet-row="problem-detail">{report.detail}</NoteRow></Card>}
      </>}
    </>
  );
}
