import { useEffect, useRef, useState, type ComponentProps } from "react";

import { BotAvatar } from "@/components/atoms/Avatar";
import { Icon } from "@/components/atoms/icons/Icon";
import { hoverGaze } from "@/components/atoms/tako/mascot-engine";
import { UnseenLearningsDot } from "@/components/organisms/review-learnings/UnseenLearningsDot";
import { OnCallMark } from "@/components/organisms/voice/call/places";
import { Crown } from "@/icons";
import { busyOnRow } from "@/lib/bot-row";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { MASCOT_INK } from "@/lib/mascot";
import { markMoves } from "@/tako/director";
import { SIDEBAR_IDLE_BEATS } from "@/tako/engine";
import { useBotMarkState } from "./mascot-presence";
import { useRowFaceDrawn } from "./sidebar-face-fill";
import { AvatarMark, FadedWhenOffline, type RowMark } from "./SidebarRowMarkers";
import type { BotRow } from "./use-bot-row";

function RowGazeAvatar(props: Omit<ComponentProps<typeof BotAvatar>, "gaze" | "trackPointer">) {
  const anchor = useRef<HTMLSpanElement>(null);
  const drawn = useRowFaceDrawn(anchor);
  const [gaze, setGaze] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const row = anchor.current?.closest<HTMLElement>("[data-sidebar-bot-row]");
    if (!row) return;
    let frame = 0;
    const look = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = anchor.current?.getBoundingClientRect();
        if (!box) return;
        const next = hoverGaze(box, event.clientX, event.clientY);
        setGaze((current) => (current && current.x === next.x && current.y === next.y ? current : next));
      });
    };
    const rest = () => { cancelAnimationFrame(frame); setGaze(null); };
    row.addEventListener("pointermove", look, { passive: true });
    row.addEventListener("pointerleave", rest);
    return () => { rest(); row.removeEventListener("pointermove", look); row.removeEventListener("pointerleave", rest); };
  }, []);
  return (
    <span ref={anchor} className="flex">
      {drawn
        ? <BotAvatar {...props} gaze={gaze ?? undefined} hovered={gaze !== null} trackPointer={false} animated={props.animated || gaze !== null} />
        : <span className="rounded-full" style={{ width: props.size, height: props.size, background: MASCOT_INK[props.bot.color] }} />}
    </span>
  );
}

const RAIL_DOT = "absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-panel";

function RailStatus({ row: { waiting, working, teammateWait, teammateWaitLabel, queued } }: { row: BotRow }) {
  if (working) return <span data-testid="working-dot" className={cn(RAIL_DOT, "bg-success")} />;
  if (waiting) {
    return (
      <span data-testid="waiting-dot" role="status" aria-label={t("sidebar.preview.waiting")}
        className="absolute -right-0.5 -bottom-0.5 flex size-5 items-center justify-center overflow-hidden rounded-full border-2 border-panel bg-warning text-[14px] font-black text-panel">
        <span aria-hidden="true">!</span>
      </span>
    );
  }
  if (teammateWait) return <span data-testid="teammate-wait-dot" role="status" aria-label={teammateWaitLabel} className={cn(RAIL_DOT, "bg-accent")} />;
  if (queued) return <span data-testid="queued-dot" role="status" aria-label={t("task.queued")} className={cn(RAIL_DOT, "bg-ink-secondary")} />;
  return null;
}

function MainBotStar({ rail }: { rail: boolean }) {
  return (
    <span data-testid="main-bot-star" className={cn("absolute bottom-0 right-0 flex size-[9.6px] items-center justify-center rounded-full bg-main-bot text-white shadow-none ring-[1.6px]", rail ? "ring-panel" : "ring-[var(--row)]")}>
      <Icon name="star" variant="filled" size={4.8} aria-label={t("sidebar.grok.mainBot")} />
    </span>
  );
}

export function SidebarRowFace({ row, rail, main, mark, onCall }: { row: BotRow; rail: boolean; main: boolean; mark: RowMark | null; onCall: string | null }) {
  const { bot, waiting, working, teammateWait, queued, mascotMotion } = row;
  const markState = useBotMarkState({ ...bot, busy: busyOnRow(bot) });
  const railStatusShown = rail && (waiting || working || teammateWait || queued);
  return (
    <span data-morph={`bot:${bot.id}`} className="relative flex shrink-0">
      <FadedWhenOffline bot={bot}>
        <RowGazeAvatar
          bot={bot}
          state={markState}
          size={40}
          motion={mascotMotion?.kind ?? "none"}
          motionKey={mascotMotion?.nonce ?? 0}
          animated={working || waiting || markMoves(markState)}
          idleBeats={SIDEBAR_IDLE_BEATS}
        />
      </FadedWhenOffline>
      {!rail && mark && !main && <AvatarMark mark={mark} />}
      <UnseenLearningsDot bot={bot} className="ring-[var(--row,var(--color-panel))]" />
      {railStatusShown && <RailStatus row={row} />}
      {main && !railStatusShown && <MainBotStar rail={rail} />}
      {rail && bot.chiefOfStaff && (
        <span className="absolute -left-1 -top-1 flex rounded-full bg-raised p-[3px]">
          <Crown size={11} strokeWidth={2.25} className="shrink-0 text-accent" role="img" aria-label={t("sidebar.bot.chiefOfStaff")} data-testid="chief-crown" />
        </span>
      )}
      {rail && onCall && (
        <span className="absolute -right-1 -top-1 flex rounded-full bg-panel p-0.5">
          <OnCallMark size="icon" bot={bot} words={onCall} />
        </span>
      )}
    </span>
  );
}
