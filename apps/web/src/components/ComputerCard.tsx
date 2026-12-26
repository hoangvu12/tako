import { createContext, use, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useComputerStill } from "@/hooks/use-computer-still";
import type { ComputerAtWork } from "@/hooks/use-computer-card";
import { usePictureFlight } from "@/hooks/use-picture-flight";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { canWatchScreens, useThisDeviceId } from "@/lib/devices";
import { motionReduced } from "@/lib/ghost-exit";
import { usePageVisible } from "@/lib/page-visible";
import { Monitor } from "../icons";
import { ASK_CARD_LIFT, ASK_CARD_RING, CARD_BUTTON_MD, cardSecondary, CardSourceIcon } from "./AskCard";
import { BotAvatar } from "./Avatar";
import { NOTICE_MOTION } from "./ComposerNoticeSlot";
import { TranscriptCardSlot } from "./TranscriptCardSlot";

export const ComputerCardContext = createContext<ComputerAtWork | null>(null);

const CARD_MOTION_MS = 240;

function workTitle({ device, surface }: ComputerAtWork, isThisPc: boolean): string {
  if (!device) return t(surface === "browser" ? "computerCard.ownBrowser" : "computerCard.ownComputer");
  return isThisPc ? t("computerCard.thisPc") : t("computerCard.device", { computer: device.name });
}

export function useWorkInView(work: ComputerAtWork): Pick<ComputerAtWork, "opens" | "liveIsShown"> & { title: string } {
  const { device, opens, liveIsShown } = work;
  const thisDevice = useThisDeviceId();
  const isThisPc = canWatchScreens() && device !== null && device.deviceId === thisDevice;
  const isScreenInFront = isThisPc && device.watch !== "tab";
  return { title: workTitle(work, isThisPc), ...(isScreenInFront ? { opens: undefined, liveIsShown: false } : { opens, liveIsShown }) };
}

const STEP_LINE = {
  waiting: { words: "computerCard.waiting", tone: "text-warning" },
  stopping: { words: "computerCard.stopping", tone: "text-ink-secondary" },
  "stop-failed": { words: "computerCard.stopFailed", tone: "text-danger" },
} as const;

export function StopSquare({ pulses }: { pulses: boolean }) {
  return <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-[2px] bg-current", pulses && "motion-safe:animate-pulse")} />;
}

function useSeen() {
  const card = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const scroller = card.current!.closest<HTMLElement>(".glass-scroller");
    const observer = new IntersectionObserver(([entry]) => setSeen(entry!.isIntersecting), {
      root: scroller,
      rootMargin: `0px 0px -${scroller ? parseFloat(getComputedStyle(scroller).scrollPaddingBottom) || 0 : 0}px 0px`,
      threshold: 0.5,
    });
    observer.observe(card.current!);
    return () => observer.disconnect();
  }, []);
  return { card, seen };
}

function Still({ picture }: { picture: string | null }) {
  const [pictures, setPictures] = useState({ under: null as string | null, top: picture });
  if (pictures.top !== picture) setPictures({ under: pictures.top, top: picture });
  if (!pictures.top) return <Monitor size={20} aria-hidden="true" />;
  return [pictures.under, pictures.top].map((src, layer) => src && (
    <img key={src} src={src} alt="" draggable={false} className="absolute inset-0 size-full object-cover object-top"
      onLoad={layer === 1 ? ({ currentTarget }) => currentTarget.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CARD_MOTION_MS, easing: "ease-out" }) : undefined} />
  ));
}

export function ComputerWorkCard({ work }: { work: ComputerAtWork }) {
  const { bot, state } = work;
  const { title, opens, liveIsShown } = useWorkInView(work);
  const { card, seen } = useSeen();
  const pageShown = usePageVisible();
  const picture = useComputerStill(bot, { wanted: seen && pageShown && state === "working", change: work.change, running: work.stepRuns, pageIsShown: work.liveIsShown && work.surface === "browser" });
  const { slot, grow } = usePictureFlight(picture, liveIsShown);
  const line = state === "working" ? { words: work.step, tone: "text-ink-secondary" } : { words: t(STEP_LINE[state].words), tone: STEP_LINE[state].tone };
  const slotClass = "relative flex h-[99px] w-44 shrink-0 items-center justify-center overflow-hidden rounded-[16px] bg-(--card-fill) text-ink-tertiary @max-[440px]/computer:h-[63px] @max-[440px]/computer:w-28";
  return (
    <div className="@container/computer w-full max-w-[560px]">
      <div ref={card} data-computer-card={state} role="group" aria-label={`${bot.name}: ${title}`}
        className={cn("flex h-[115px] w-full items-center gap-3 rounded-[24px] p-2 ps-4 text-start", ASK_CARD_RING, ASK_CARD_LIFT)}>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex h-5 items-center gap-2">
            <CardSourceIcon><BotAvatar bot={bot} state="happy" size={14} animated={false} motion="none" motionKey={0} label="" /></CardSourceIcon>
            <span dir="auto" className="min-w-0 truncate text-[13px] font-medium leading-[18px] text-ink">{bot.name}</span>
          </div>
          <p dir="auto" title={title} className="truncate ps-1 text-[15px] font-semibold leading-[22px] text-ink">{title}</p>
          <p dir="auto" title={line.words} data-computer-step="" className={cn("h-5 truncate ps-1 text-[14px] leading-5", line.tone)}>{line.words}</p>
        </div>
        <button type="button" data-computer-stop="" disabled={state === "stopping"} onClick={work.stop} aria-label={t("chat.stop")}
          className={cn(cardSecondary(CARD_BUTTON_MD), "@max-[440px]/computer:w-8 @max-[440px]/computer:px-0 pointer-coarse:@max-[440px]/computer:w-11")}>
          <StopSquare pulses={state === "stopping"} /><span className="ms-0.5 @max-[440px]/computer:hidden">{t("chat.stop")}</span>
        </button>
        {opens ? (
          <button ref={slot} type="button" data-computer-picture="" aria-label={opens.label} title={opens.label} onClick={() => { grow(); opens.open(); }}
            className={cn(slotClass, "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}><Still picture={picture} /></button>
        ) : <div data-computer-picture="" className={slotClass}><Still picture={picture} /></div>}
      </div>
    </div>
  );
}

export function ComputerCardSlot() {
  const work = use(ComputerCardContext);
  return <TranscriptCardSlot>{work && <ComputerWorkCard work={work} />}</TranscriptCardSlot>;
}

export function ComputerQuestionSlot({ cardStands, answered, children }: { cardStands: boolean; answered: boolean; children: ReactNode }) {
  const work = use(ComputerCardContext);
  const shown = cardStands && work ? "card" : answered ? "line" : "question";
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  const drawn = useRef<{ shown: string; height: number }>(undefined);
  const sizing = useRef<Animation>(undefined);
  useLayoutEffect(() => {
    const before = drawn.current, height = inner.current!.offsetHeight;
    drawn.current = { shown, height };
    if (!before || before.shown === shown || motionReduced() || !box.current!.animate) return;
    const from = sizing.current?.playState === "running" ? box.current!.getBoundingClientRect().height : before.height;
    sizing.current?.cancel();
    const timing = { duration: CARD_MOTION_MS, easing: NOTICE_MOTION.collapseEase };
    sizing.current = box.current!.animate([{ height: `${from}px`, overflow: "hidden" }, { height: `${height}px`, overflow: "hidden" }], timing);
    inner.current!.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  });
  return <div ref={box}><div ref={inner}>{shown === "card" ? <ComputerWorkCard work={work!} /> : children}</div></div>;
}
